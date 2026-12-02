// Citation data model, name and date parsing, and citation formatting. Shared by the
// popup and the library page.
//
// A citation is stored in chrome.storage.local as:
// { id, key, type, title, authors: [{ family, given } | { literal }], date,
//   container, volume, issue, pages, publisher, doi, isbn, url, pdfUrl, abstract,
//   project, tags: [], notes, quotes: [{ id, text, added }], dateAdded }
// `date` is "YYYY", "YYYY-MM" or "YYYY-MM-DD". `container` is the journal, website,
// proceedings or book the work appears in. `project` is a project id, or "" for unfiled.
// `key` is the BibTeX cite key, unique across the library.

const TYPES = {
  article: "Journal article",
  conference: "Conference paper",
  book: "Book",
  chapter: "Book chapter",
  report: "Report",
  thesis: "Thesis",
  webpage: "Web page",
};

const STYLES = {
  apa: "APA 7",
  mla: "MLA 9",
  chicago: "Chicago (author-date)",
  ieee: "IEEE",
  bibtex: "BibTeX",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MLA_MONTHS = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
const IEEE_MONTHS = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.", "Sep.", "Oct.", "Nov.", "Dec."];

// ---------- Text helpers ----------

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const htmlToText = (html) =>
  String(html)
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

// True when the visible text already ends in sentence punctuation.
const endsPunct = (html) => /[.?!]["”’]?$/.test(htmlToText(html).trim());
// Adds a closing period unless the text already ends with one (or ? or !).
const end = (html) => (html && !endsPunct(html) ? html + "." : html);
const ital = (s) => (s ? `<i>${esc(s)}</i>` : "");
const pageRange = (p) => String(p || "").replace(/\s*[-–—]+\s*/g, "–");
const pagePrefix = (p) => (/[–,]/.test(pageRange(p)) ? "pp." : "p.");

// Only http(s) links are shown as links; anything else scraped from a page is dropped.
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");

// DOIs are case-insensitive; arXiv's are written "10.48550/arXiv.…" but DataCite
// returns them in capitals.
function normalizeDoi(s) {
  const m = String(s || "").match(/10\.\d{4,9}\/[^\s"<>]+/);
  return m ? m[0].replace(/[.,;)\]]+$/, "").replace(/^10\.48550\/arxiv\./i, "10.48550/arXiv.") : "";
}

const doiUrl = (doi) => (doi ? `https://doi.org/${doi}` : "");
// The link printed at the end of a citation: the DOI when there is one, else the URL.
const citeLink = (c) => doiUrl(c.doi) || safeUrl(c.url);

// ---------- Names ----------

const PARTICLES = new Set(["van", "von", "der", "den", "de", "del", "della", "di", "da", "du", "la", "le", "dos", "das", "ter", "ten", "bin", "al", "el"]);
const ORG_RE =
  /\b(organi[sz]ation|institute|university|association|society|council|committee|agency|department|ministry|foundation|cent(er|re)|group|team|staff|press|news|inc|ltd|llc|corp|company|board|office|bureau|commission|network|consortium|collaboration|editors|editorial)\b/i;

// Parses "Family, Given", "Given Family" or "{Organization Name}" into an author object.
// Names that look like organizations become { literal } so they are never inverted.
function parseName(raw) {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (s.startsWith("{") && s.endsWith("}")) return { literal: s.slice(1, -1).trim() };
  if (ORG_RE.test(s)) return { literal: s };
  if (s.includes(",")) {
    const [family, ...rest] = s.split(",");
    const given = rest.join(",").trim();
    return given ? { family: family.trim(), given } : { literal: family.trim() };
  }
  const parts = s.split(" ");
  if (parts.length === 1 || parts.length > 5) return { literal: s };
  // "Ludwig van Beethoven": particles stay with the family name.
  let i = parts.length - 1;
  while (i > 1 && PARTICLES.has(parts[i - 1].toLowerCase())) i--;
  return { family: parts.slice(i).join(" "), given: parts.slice(0, i).join(" ") };
}

// One author per line; semicolons also separate authors.
const parseAuthors = (text) =>
  String(text || "")
    .split(/\n|;/)
    .map(parseName)
    .filter(Boolean);

function authorToText(a) {
  if (a.literal) {
    const reparsed = parseName(a.literal);
    return reparsed && reparsed.literal === a.literal ? a.literal : `{${a.literal}}`;
  }
  return a.given ? `${a.family}, ${a.given}` : a.family || "";
}
const authorsToText = (list) => (list || []).map(authorToText).join("\n");

// "Jean-Paul Robert" -> "J.-P. R."
const initials = (given) =>
  String(given || "")
    .replace(/\./g, ". ")
    .split(/\s+/)
    .filter(Boolean)
    .map((part) =>
      part
        .split("-")
        .filter(Boolean)
        .map((p) => Array.from(p)[0].toUpperCase() + ".")
        .join("-")
    )
    .join(" ");

const surname = (a) => a.literal || a.family || "";
const invertedName = (a) => a.literal || [a.family, a.given].filter(Boolean).join(", ");
const directName = (a) => a.literal || [a.given, a.family].filter(Boolean).join(" ");

// ---------- Dates ----------

// Turns "2020/3/15", "2020-03-15T10:00Z", "15 March 2020", "Mar 2020" or "2020" into
// "YYYY-MM-DD", "YYYY-MM" or "YYYY". Returns "" when there's no year.
function normDate(input) {
  const s = String(input || "").trim();
  if (!s) return "";
  const iso = s.match(/^(\d{4})(?:[-\/.](\d{1,2})(?:[-\/.](\d{1,2}))?)?/);
  if (iso) {
    const [, y, m, d] = iso;
    if (!m || +m < 1 || +m > 12) return y;
    if (!d || +d < 1 || +d > 31) return `${y}-${m.padStart(2, "0")}`;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const year = s.match(/\b(1[5-9]\d\d|20\d\d|21\d\d)\b/)?.[1];
  if (!year) return "";
  const month = MONTHS.findIndex((name) => new RegExp(`\\b${name.slice(0, 3)}`, "i").test(s));
  if (month < 0) return year;
  const mm = String(month + 1).padStart(2, "0");
  const day = s.replace(year, "").match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/)?.[1];
  return day && +day <= 31 ? `${year}-${mm}-${day.padStart(2, "0")}` : `${year}-${mm}`;
}

function parseDate(date) {
  const [y, m, d] = String(date || "").split("-").map(Number);
  return { y: y || 0, m: m || 0, d: d || 0 };
}

const today = () => new Date().toISOString().slice(0, 10);

// ---------- APA 7 ----------

function apaAuthors(list) {
  const names = list.map((a) => a.literal || [a.family, initials(a.given)].filter(Boolean).join(", "));
  if (names.length <= 1) return names[0] || "";
  if (names.length <= 20) return `${names.slice(0, -1).join(", ")}, & ${names.at(-1)}`;
  return `${names.slice(0, 19).join(", ")}, . . . ${names.at(-1)}`;
}

function apa(c) {
  const { y, m, d } = parseDate(c.date);
  let when = y ? String(y) : "n.d.";
  if (y && m && c.type === "webpage") when += `, ${MONTHS[m - 1]}${d ? " " + d : ""}`;

  const italicTitle = ["book", "report", "thesis", "webpage"].includes(c.type);
  let title = italicTitle ? ital(c.title) : esc(c.title);
  if (c.type === "thesis") title += ` [Thesis${c.publisher ? ", " + esc(c.publisher) : ""}]`;

  const authors = esc(apaAuthors(c.authors || []));
  const parts = authors
    ? [end(authors), `(${when}).`, end(title)]
    : [end(title), `(${when}).`];

  const notAuthor = (s) => s && !(c.authors || []).some((a) => a.literal === s);
  switch (c.type) {
    case "article": {
      let src = ital(c.container);
      if (c.volume) src += `${src ? ", " : ""}${ital(c.volume)}${c.issue ? `(${esc(c.issue)})` : ""}`;
      if (c.pages) src += `${src ? ", " : ""}${esc(pageRange(c.pages))}`;
      if (src) parts.push(end(src));
      break;
    }
    case "chapter":
    case "conference": {
      let src = c.container ? `In ${ital(c.container)}` : "";
      if (c.pages) src += `${src ? " " : ""}(${pagePrefix(c.pages)} ${esc(pageRange(c.pages))})`;
      if (src) parts.push(end(src));
      if (notAuthor(c.publisher)) parts.push(end(esc(c.publisher)));
      break;
    }
    case "book":
    case "report":
      if (notAuthor(c.publisher)) parts.push(end(esc(c.publisher)));
      break;
    case "webpage":
      if (notAuthor(c.container)) parts.push(end(esc(c.container)));
      break;
  }
  const link = citeLink(c);
  if (link) parts.push(esc(link));
  return parts.join(" ");
}

// ---------- MLA 9 ----------

function mlaAuthors(list) {
  if (!list.length) return "";
  if (list.length === 1) return invertedName(list[0]);
  if (list.length === 2) return `${invertedName(list[0])}, and ${directName(list[1])}`;
  return `${invertedName(list[0])}, et al.`;
}

function mlaDate(date) {
  const { y, m, d } = parseDate(date);
  if (!y) return "";
  if (m && d) return `${d} ${MLA_MONTHS[m - 1]} ${y}`;
  if (m) return `${MLA_MONTHS[m - 1]} ${y}`;
  return String(y);
}

// "Title." with the period inside the quotes, unless the title ends in ? or !.
const quotedTitle = (t, punct = ".") => `“${esc(t)}${endsPunct(esc(t)) ? "" : punct}”`;

function mla(c) {
  const parts = [];
  const authors = mlaAuthors(c.authors || []);
  if (authors) parts.push(end(esc(authors)));
  const italicTitle = ["book", "report", "thesis"].includes(c.type);
  if (c.title) parts.push(italicTitle ? end(ital(c.title)) : quotedTitle(c.title));

  const elements = [];
  if (!italicTitle && c.container) elements.push(ital(c.container));
  if (c.volume) elements.push(`vol. ${esc(c.volume)}`);
  if (c.issue) elements.push(`no. ${esc(c.issue)}`);
  if (c.publisher && c.type !== "article" && c.publisher !== c.container) {
    elements.push(c.type === "thesis" ? `${esc(c.publisher)}, Thesis` : esc(c.publisher));
  }
  const date = mlaDate(c.date);
  if (date) elements.push(date);
  if (c.pages) elements.push(`${pagePrefix(c.pages)} ${esc(pageRange(c.pages))}`);
  const link = citeLink(c);
  if (link) elements.push(esc(link));
  if (elements.length) parts.push(end(elements.join(", ")));
  return parts.join(" ");
}

// ---------- Chicago author-date ----------

function chicagoAuthors(list) {
  if (!list.length) return "";
  const truncated = list.length > 10;
  const shown = truncated ? list.slice(0, 7) : list;
  const names = [invertedName(shown[0]), ...shown.slice(1).map(directName)];
  if (truncated) return `${names.join(", ")}, et al.`;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

function chicago(c) {
  const { y, m, d } = parseDate(c.date);
  const year = y ? String(y) : "n.d.";
  const italicTitle = ["book", "report", "thesis"].includes(c.type);
  const title = italicTitle ? end(ital(c.title)) : quotedTitle(c.title);
  const authors = chicagoAuthors(c.authors || []);
  const parts = authors ? [end(esc(authors)), end(year), title] : [title, end(year)];

  switch (c.type) {
    case "article": {
      let src = ital(c.container);
      if (c.volume) src += ` ${esc(c.volume)}`;
      if (c.issue) src += ` (${esc(c.issue)})`;
      if (c.pages) src += `${c.volume || c.issue ? ":" : ","} ${esc(pageRange(c.pages))}`;
      if (src.trim()) parts.push(end(src.trim()));
      break;
    }
    case "chapter":
    case "conference": {
      let src = c.container ? `In ${ital(c.container)}` : "";
      if (c.pages) src += `${src ? ", " : ""}${esc(pageRange(c.pages))}`;
      if (src) parts.push(end(src));
      if (c.publisher) parts.push(end(esc(c.publisher)));
      break;
    }
    case "thesis":
      parts.push(end(`Thesis${c.publisher ? ", " + esc(c.publisher) : ""}`));
      break;
    case "book":
    case "report":
      if (c.publisher) parts.push(end(esc(c.publisher)));
      break;
    case "webpage":
      if (c.container) parts.push(end(esc(c.container)));
      if (y && m) parts.push(`${MONTHS[m - 1]}${d ? " " + d : ""}, ${y}.`);
      break;
  }
  const link = citeLink(c);
  if (link) parts.push(end(esc(link)));
  return parts.join(" ");
}

// ---------- IEEE ----------

function ieeeAuthors(list) {
  const names = list.map((a) => a.literal || [initials(a.given), a.family].filter(Boolean).join(" "));
  if (names.length > 6) return `${names[0]} et al.`;
  if (names.length <= 1) return names[0] || "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

function ieee(c) {
  const { y, m, d } = parseDate(c.date);
  const authors = esc(ieeeAuthors(c.authors || []));
  const head = authors ? `${authors}, ` : "";
  const pages = c.pages ? `${pagePrefix(c.pages)} ${esc(pageRange(c.pages))}` : "";
  const monthYear = y ? `${m ? IEEE_MONTHS[m - 1] + " " : ""}${y}` : "";

  if (c.type === "book") {
    return end(`${head}${ital(c.title)}. ${[esc(c.publisher), y].filter(Boolean).join(", ")}`) + doiTail(c);
  }
  if (c.type === "webpage") {
    let s = `${head}${quotedTitle(c.title, ",")}`;
    if (c.container) s += ` ${end(esc(c.container))}`;
    const accessed = parseDate(c.dateAdded);
    if (accessed.y) s += ` Accessed: ${IEEE_MONTHS[accessed.m - 1]} ${accessed.d}, ${accessed.y}.`;
    if (safeUrl(c.url)) s += ` [Online]. Available: ${esc(c.url)}`;
    return s;
  }

  let rest;
  if (c.type === "article") {
    rest = [ital(c.container), c.volume && `vol. ${esc(c.volume)}`, c.issue && `no. ${esc(c.issue)}`, pages, monthYear];
  } else if (c.type === "conference" || c.type === "chapter") {
    rest = [c.container && `in ${ital(c.container)}`, esc(c.publisher), y && String(y), pages];
  } else if (c.type === "thesis") {
    rest = ["Thesis", esc(c.publisher), y && String(y)];
  } else {
    rest = [esc(c.publisher), monthYear];
  }
  rest = rest.filter(Boolean).join(", ");
  if (c.doi) rest += `${rest ? ", " : ""}doi: ${esc(c.doi)}`;
  const title = rest ? quotedTitle(c.title, ",") : quotedTitle(c.title);
  let s = `${head}${title}${rest ? " " + end(rest) : ""}`;
  if (!c.doi && safeUrl(c.url)) s += ` [Online]. Available: ${esc(c.url)}`;
  return s;
}

const doiTail = (c) => (c.doi ? ` doi: ${esc(c.doi)}.` : safeUrl(c.url) ? ` [Online]. Available: ${esc(c.url)}` : "");

// ---------- BibTeX ----------

const BIB_TYPES = { article: "article", conference: "inproceedings", book: "book", chapter: "incollection", thesis: "phdthesis", report: "techreport", webpage: "misc" };
const STOP_WORDS = new Set(["a", "an", "the", "on", "of", "in", "for", "and", "to", "with", "from", "at", "by", "is", "are", "toward", "towards", "how", "what", "why"]);
const asciiWord = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]/g, "");

// e.g. "smith2020attention"
function baseKey(c) {
  const first = (c.authors || [])[0];
  const who = asciiWord(first ? first.family || String(first.literal || "").split(/\s+/)[0] : "").toLowerCase() || "anon";
  const year = parseDate(c.date).y || "nd";
  const word = (c.title || "").split(/\s+/).map(asciiWord).find((w) => w && !STOP_WORDS.has(w.toLowerCase())) || "";
  return who + year + word.toLowerCase();
}

// A cite key not used by any other citation in the library.
function uniqueKey(c, citations) {
  const taken = new Set(citations.filter((o) => o.id !== c.id).map((o) => o.key));
  const base = baseKey(c);
  if (!taken.has(base)) return base;
  for (const suffix of "bcdefghijklmnopqrstuvwxyz") if (!taken.has(base + suffix)) return base + suffix;
  return base + Date.now().toString(36);
}

const bibEsc = (s) => String(s).replace(/([&%#_$])/g, "\\$1");

function bibtex(c) {
  const { y, m } = parseDate(c.date);
  const fields = [];
  const add = (name, value, raw = false) => {
    if (value) fields.push(`  ${name} = {${raw ? value : bibEsc(value)}}`);
  };
  add("author", (c.authors || []).map((a) => (a.literal ? `{${a.literal}}` : invertedName(a))).join(" and "));
  add("title", c.title);
  if (c.type === "article") add("journal", c.container);
  else if (["conference", "chapter"].includes(c.type)) add("booktitle", c.container);
  else if (c.type === "webpage") add("howpublished", c.container);
  add("year", y && String(y));
  add("month", m && String(m));
  add("volume", c.volume);
  add("number", c.issue);
  add("pages", c.pages && pageRange(c.pages).replace(/–/g, "--"));
  add({ thesis: "school", report: "institution" }[c.type] || "publisher", c.publisher);
  add("isbn", c.isbn);
  add("doi", c.doi, true);
  add("url", safeUrl(c.url), true);
  if (c.type === "webpage" && c.dateAdded) add("note", `Accessed: ${c.dateAdded}`);
  add("keywords", (c.tags || []).join(", "));
  return `@${BIB_TYPES[c.type] || "misc"}{${c.key || baseKey(c)},\n${fields.join(",\n")}\n}`;
}

// ---------- RIS and CSV ----------

const RIS_TYPES = { article: "JOUR", conference: "CONF", book: "BOOK", chapter: "CHAP", thesis: "THES", report: "RPRT", webpage: "ELEC" };

function ris(c) {
  const lines = [`TY  - ${RIS_TYPES[c.type] || "GEN"}`];
  const add = (tag, v) => v && lines.push(`${tag}  - ${String(v).replace(/\s+/g, " ")}`);
  for (const a of c.authors || []) add("AU", invertedName(a));
  add("TI", c.title);
  add("T2", c.container);
  const { y, m, d } = parseDate(c.date);
  add("PY", y);
  if (y) add("DA", `${y}/${m ? String(m).padStart(2, "0") : ""}/${d ? String(d).padStart(2, "0") : ""}/`);
  add("VL", c.volume);
  add("IS", c.issue);
  const [sp, ep] = pageRange(c.pages).split("–");
  add("SP", sp);
  add("EP", ep);
  add("PB", c.publisher);
  add("SN", c.isbn);
  add("DO", c.doi);
  add("UR", safeUrl(c.url));
  add("L1", safeUrl(c.pdfUrl));
  add("AB", c.abstract);
  for (const t of c.tags || []) add("KW", t);
  add("N1", c.notes);
  lines.push("ER  - ");
  return lines.join("\r\n");
}

function csv(list, projectName) {
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["Title", "Authors", "Year", "Type", "Journal / website", "Volume", "Issue", "Pages", "Publisher", "DOI", "URL", "PDF", "Project", "Tags", "Notes", "Quotes", "Date added", "APA citation"];
  const rows = list.map((c) => [
    c.title,
    (c.authors || []).map(invertedName).join("; "),
    parseDate(c.date).y || "",
    TYPES[c.type] || c.type,
    c.container,
    c.volume,
    c.issue,
    c.pages,
    c.publisher,
    c.doi,
    c.url,
    c.pdfUrl,
    projectName(c.project),
    (c.tags || []).join(", "),
    c.notes,
    (c.quotes || []).map((q) => q.text).join("\n\n"),
    c.dateAdded,
    formatCitation(c, "apa").text,
  ]);
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

// ---------- Public formatting API ----------

// Returns { html, text } for one reference-list entry in the given style.
function formatCitation(c, style) {
  if (style === "bibtex") {
    const text = bibtex(c);
    return { html: `<code class="bib">${esc(text)}</code>`, text };
  }
  const html = ({ apa, mla, chicago, ieee }[style] || apa)(c);
  return { html, text: htmlToText(html) };
}

// The in-text (parenthetical) citation, or "" for styles that number their references.
function inText(c, style) {
  if (style === "bibtex") return `\\cite{${c.key || baseKey(c)}}`;
  if (style === "ieee") return "";
  const list = c.authors || [];
  const year = parseDate(c.date).y || "n.d.";
  let who;
  if (!list.length) {
    const words = String(c.title || "Untitled").split(/\s+/);
    const short = words.slice(0, 4).join(" ") + (words.length > 4 ? "…" : "");
    // APA puts the comma inside the quotation marks: (“Title,” n.d.)
    if (style === "apa") return `(“${short},” ${year})`;
    who = `“${short}”`;
  } else if (list.length === 1) who = surname(list[0]);
  else if (list.length === 2) who = `${surname(list[0])} ${style === "apa" ? "&" : "and"} ${surname(list[1])}`;
  else if (list.length === 3 && style === "chicago") who = `${surname(list[0])}, ${surname(list[1])}, and ${surname(list[2])}`;
  else who = `${surname(list[0])} et al.`;
  if (style === "apa") return `(${who}, ${year})`;
  if (style === "mla") return `(${who})`;
  return `(${who} ${year})`;
}

// Alphabetical by first author (or title), then year. IEEE keeps the given order.
function sortForBibliography(list, style) {
  if (style === "ieee") return list;
  const sortName = (c) => ((c.authors || [])[0] ? surname(c.authors[0]) : c.title || "").toLowerCase();
  return [...list].sort((a, b) => sortName(a).localeCompare(sortName(b)) || parseDate(a.date).y - parseDate(b.date).y);
}

// A whole reference list as { html, text }.
function bibliography(list, style) {
  const sorted = sortForBibliography(list, style);
  if (style === "bibtex") {
    const text = sorted.map(bibtex).join("\n\n");
    return { html: `<pre>${esc(text)}</pre>`, text };
  }
  const entries = sorted.map((c, i) => {
    const { html } = formatCitation(c, style);
    return style === "ieee" ? `[${i + 1}] ${html}` : html;
  });
  return {
    html: entries.map((e) => `<p style="padding-left:0.5in;text-indent:-0.5in">${e}</p>`).join(""),
    text: entries.map(htmlToText).join("\n\n"),
  };
}

// Registry data (from a DOI lookup) wins for bibliographic fields; the page keeps its
// own link, PDF link and abstract when it has them.
const PAGE_FIRST = new Set(["url", "pdfUrl", "abstract"]);
function mergeLookup(page, registry) {
  const out = { ...page };
  for (const [k, v] of Object.entries(registry)) {
    const empty = v == null || v === "" || (Array.isArray(v) && !v.length);
    if (empty || (PAGE_FIRST.has(k) && page[k])) continue;
    out[k] = v;
  }
  return out;
}

// ---------- Clipboard and downloads ----------

// Copies with formatting (italics survive pasting into Word or Docs) and a plain-text
// fallback.
async function copyRich(html, text) {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

function download(filename, content, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

if (typeof module !== "undefined") {
  module.exports = { parseName, parseAuthors, authorsToText, normDate, parseDate, formatCitation, inText, bibliography, bibtex, ris, csv, uniqueKey, baseKey, normalizeDoi, mergeLookup, initials };
}
