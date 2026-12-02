// Reads BibTeX and BibLaTeX files (from Zotero, Mendeley, JabRef, Google Scholar,
// Overleaf…) into citations.
//
// Handles braces and quotes, @string macros and # concatenation, month macros,
// @comment/@preamble, and turns LaTeX (accents like {\"o}, \emph{}, --, ~) into plain
// text. Cite keys are kept so existing \cite{…} commands keep working.

const BIB_MONTHS = { jan: "1", feb: "2", mar: "3", apr: "4", may: "5", jun: "6", jul: "7", aug: "8", sep: "9", oct: "10", nov: "11", dec: "12" };

// ---------- LaTeX to text ----------

const LATEX_ACCENTS = { "'": "́", "`": "̀", "^": "̂", '"': "̈", "~": "̃", "=": "̄", ".": "̇", u: "̆", v: "̌", H: "̋", c: "̧", k: "̨", r: "̊", d: "̣", b: "̱" };
const LATEX_SYMBOLS = { ss: "ß", o: "ø", O: "Ø", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", l: "ł", L: "Ł", i: "ı", j: "ȷ", ldots: "…", dots: "…", textendash: "–", textemdash: "—", textquoteright: "’", textquoteleft: "‘", textquotedblleft: "“", textquotedblright: "”", copyright: "©", textregistered: "®", texttrademark: "™", S: "§", P: "¶", pounds: "£", euro: "€", textdegree: "°", textasciitilde: "~", textbackslash: "\\" };
const LATEX_WRAPPERS = "emph|textit|textbf|textsc|texttt|textrm|textsf|textup|textmd|textnormal|textsl|mathrm|mathit|mathbf|mathsf|mathtt|mathcal|mbox|hbox|url|text|textsuperscript|textsubscript|uppercase|lowercase|MakeUppercase|MakeLowercase|MakeTextUppercase|MakeTextLowercase|enquote|NoCaseChange|bibstring|mkbibquote|mkbibemph|path|nolinkurl";

function latexToText(s) {
  let t = String(s ?? "");
  // \'{e}, \'e, {\'e}, \c{c}, \c c, \'{\i}
  t = t.replace(/\\([`'^"~=.]|[uvHckrdb](?=[\s{]))\s*(?:\{\s*(\\?[A-Za-z])\s*\}|(\\?[A-Za-z]))/g, (m, accent, braced, bare) => {
    const letter = (braced || bare).replace(/^\\([ij])$/, "$1");
    return (letter + LATEX_ACCENTS[accent]).normalize("NFC");
  });
  t = t.replace(/\\href\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, "$1");
  const wrapper = new RegExp(`\\\\(?:${LATEX_WRAPPERS})\\s*\\{([^{}]*)\\}`, "g");
  for (let before = ""; before !== t; ) {
    before = t;
    t = t.replace(wrapper, "$1");
  }
  t = t.replace(/\\([A-Za-z]+)(?![A-Za-z])\s*(\{\})?/g, (m, name) => (name in LATEX_SYMBOLS ? LATEX_SYMBOLS[name] : m));
  t = t
    .replace(/\\([&%_#${}])/g, "$1")
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/``/g, "“")
    .replace(/''/g, "”")
    .replace(/(?<!\\)\$/g, "")
    .replace(/\\\\/g, " ")
    .replace(/(?<!\\)~/g, " ")
    .replace(/[{}]/g, "")
    .replace(/\\([A-Za-z]+)\s?/g, "$1") // unknown commands like \LaTeX keep their name
    .replace(/\\(.)/g, "$1");
  return t.replace(/\s+/g, " ").trim();
}

// For URLs, DOIs and keys: only drop braces and escapes, never touch dashes or ~.
const latexRaw = (s) => String(s ?? "").replace(/\\([&%_#$~])/g, "$1").replace(/[{}]/g, "").trim();

// ---------- Parsing ----------

// Splits on `sep` (a regex matched at each position) only outside braces.
function splitTopLevel(s, sep) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (depth === 0) {
      const m = sep.exec(s.slice(i));
      if (m && m.index === 0) {
        parts.push(s.slice(start, i));
        i += m[0].length - 1;
        start = i + 1;
      }
    }
  }
  parts.push(s.slice(start));
  return parts;
}

// Index of the brace closing the one at `open`, or -1.
function matchBrace(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\") i++;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  return -1;
}

// Parses `name = value, …` where a value is {…}, "…", a number or a macro, joined by #.
function parseBibFields(s, strings) {
  const fields = {};
  let p = 0;
  const skip = () => {
    while (p < s.length && /[\s,]/.test(s[p])) p++;
  };
  while (p < s.length) {
    skip();
    const name = /^[^\s=,{}"#]+/.exec(s.slice(p))?.[0];
    if (!name) break;
    p += name.length;
    while (/\s/.test(s[p])) p++;
    if (s[p] !== "=") {
      // A field without a value; skip to the next comma.
      const next = s.indexOf(",", p);
      p = next < 0 ? s.length : next;
      continue;
    }
    p++;
    let value = "";
    for (;;) {
      while (/\s/.test(s[p])) p++;
      if (s[p] === "{") {
        const end = matchBrace(s, p);
        if (end < 0) throw new Error(`unclosed brace in ${name}`);
        value += s.slice(p + 1, end);
        p = end + 1;
      } else if (s[p] === '"') {
        let depth = 0;
        let q = p + 1;
        for (; q < s.length; q++) {
          if (s[q] === "\\") q++;
          else if (s[q] === "{") depth++;
          else if (s[q] === "}") depth--;
          else if (s[q] === '"' && depth === 0) break;
        }
        value += s.slice(p + 1, q);
        p = q + 1;
      } else {
        const token = /^[^\s,#}]+/.exec(s.slice(p))?.[0] || "";
        p += token.length;
        value += /^\d+$/.test(token) ? token : strings[token.toLowerCase()] ?? token;
      }
      while (/\s/.test(s[p])) p++;
      if (s[p] === "#") {
        p++;
        continue;
      }
      break;
    }
    fields[name.toLowerCase()] = value;
  }
  return fields;
}

// Returns { entries: [{ type, key, fields }], errors: [message] }.
//
// The file is cut into chunks at each "@type{" that starts a line, and each chunk is
// parsed on its own, so one entry with a missing brace can't swallow the rest.
function parseBibTeX(text) {
  const entries = [];
  const errors = [];
  const strings = { ...BIB_MONTHS };
  const starts = [...text.matchAll(/^[ \t]*@\s*[A-Za-z]+\s*[{(]/gm)].map((m) => m.index);
  if (!starts.length || starts[0] > 0) starts.unshift(0);
  starts.forEach((start, n) => parseBibChunk(text.slice(start, starts[n + 1] ?? text.length), entries, errors, strings));
  return { entries, errors };
}

function parseBibChunk(text, entries, errors, strings) {
  // Names an entry in error messages by its cite key when it has one.
  const label = (at, type) => {
    const key = /^@\s*[A-Za-z]+\s*[{(]\s*([^,\s{}()]+)\s*,/.exec(text.slice(at, at + 200))?.[1];
    return key ? `“${key}”` : `An @${type} entry`;
  };
  let i = 0;
  for (;;) {
    const at = text.indexOf("@", i);
    if (at < 0) break;
    const head = /^@\s*([A-Za-z]+)\s*([{(])/.exec(text.slice(at, at + 60));
    if (!head) {
      i = at + 1;
      continue;
    }
    const type = head[1].toLowerCase();
    const open = at + head[0].length - 1;
    let end;
    if (head[2] === "{") end = matchBrace(text, open);
    else {
      let depth = 0;
      for (end = open + 1; end < text.length; end++) {
        const ch = text[end];
        if (ch === "\\") end++;
        else if (ch === "{") depth++;
        else if (ch === "}") depth--;
        else if (ch === ")" && depth === 0) break;
      }
      if (end >= text.length) end = -1;
    }
    if (end < 0) {
      errors.push(`${label(at, type)} is missing a closing brace, so it was skipped.`);
      break;
    }
    const body = text.slice(open + 1, end);
    i = end + 1;
    if (type === "comment" || type === "preamble") continue;
    try {
      if (type === "string") {
        Object.assign(strings, Object.fromEntries(Object.entries(parseBibFields(body, strings)).map(([k, v]) => [k.toLowerCase(), v])));
        continue;
      }
      const comma = body.indexOf(",");
      const key = (comma < 0 ? body : body.slice(0, comma)).trim();
      const fields = comma < 0 ? {} : parseBibFields(body.slice(comma + 1), strings);
      entries.push({ type, key, fields });
    } catch (err) {
      errors.push(`${label(at, type)} couldn't be read (${err.message}), so it was skipped.`);
    }
  }
}

// ---------- Entries to citations ----------

// "Last, First", "Last, Jr, First", "First von Last" or "{Organization Name}".
function bibName(raw) {
  const s = raw.trim();
  if (!s || s.toLowerCase() === "others") return null;
  if (s.startsWith("{") && matchBrace(s, 0) === s.length - 1) return { literal: latexToText(s.slice(1, -1)) };
  const parts = splitTopLevel(s, /^,/).map(latexToText);
  if (parts.length >= 3) return { family: parts[0], given: parts[2] };
  if (parts.length === 2) return parts[1] ? { family: parts[0], given: parts[1] } : { literal: parts[0] };
  return parseName(parts[0]);
}

const bibNames = (value) => splitTopLevel(String(value || ""), /^\s+and\s+/i).map(bibName).filter(Boolean);

const BIB_TYPE_MAP = {
  article: "article",
  periodical: "article",
  preprint: "article",
  inproceedings: "conference",
  conference: "conference",
  book: "book",
  mvbook: "book",
  booklet: "book",
  proceedings: "book",
  collection: "book",
  inbook: "chapter",
  incollection: "chapter",
  inreference: "chapter",
  bookinbook: "chapter",
  phdthesis: "thesis",
  mastersthesis: "thesis",
  thesis: "thesis",
  techreport: "report",
  report: "report",
  manual: "report",
  online: "webpage",
  electronic: "webpage",
  www: "webpage",
  webpage: "webpage",
};

function bibEntryToCitation({ type, key, fields: f }) {
  const text = (...names) => {
    for (const n of names) if (f[n]) return latexToText(f[n]);
    return "";
  };
  const raw = (n) => latexRaw(f[n]);

  const howpublished = f.howpublished || "";
  const url = raw("url") || howpublished.match(/\\url\s*\{([^}]*)\}/)?.[1] || (/^\s*\{?https?:/.test(howpublished) ? latexRaw(howpublished) : "");

  // arXiv papers: eprint fields, or Google Scholar's "journal = {arXiv preprint arXiv:…}".
  const arxivSource = [f.eprinttype, f.archiveprefix, f.journal, f.note, f.url, f.publisher].join(" ");
  const arxivId =
    (/arxiv/i.test(arxivSource) && raw("eprint").replace(/^arxiv:/i, "")) ||
    arxivSource.match(/arxiv[:\s/.]*(\d{4}\.\d{4,5})/i)?.[1] ||
    "";

  let journal = text("journal", "journaltitle");
  if (arxivId && (!journal || /^arxiv\b/i.test(journal))) journal = "arXiv";

  let citeType = BIB_TYPE_MAP[type];
  if (!citeType) {
    if (journal) citeType = "article";
    else if (url && !text("publisher", "institution")) citeType = "webpage";
    else citeType = "report";
  }
  // Zotero exports arXiv papers as @online or @misc.
  if (arxivId && ["webpage", "report"].includes(citeType)) {
    citeType = "article";
    journal ||= "arXiv";
  }

  const year = (text("year").match(/\d{4}/) || [])[0] || "";
  const monthRaw = text("month").toLowerCase();
  const month = /^\d+$/.test(monthRaw) ? +monthRaw : MONTHS.findIndex((m) => monthRaw && m.toLowerCase().startsWith(monthRaw.slice(0, 3))) + 1;
  const date = normDate(text("date")) || (year && month >= 1 && month <= 12 ? `${year}-${String(month).padStart(2, "0")}` : year);

  let container = "";
  if (citeType === "article") container = journal;
  else if (citeType === "conference" || citeType === "chapter") container = text("booktitle", "maintitle") || journal;
  else if (citeType === "webpage") container = text("organization", "publisher") || (howpublished && !url ? latexToText(howpublished) : "");
  else container = text("series");

  const note = text("note", "annote", "annotation");
  const notes = /^arxiv preprint|^accessed|^visited|^url|^\\url|^\d{4}-\d{2}-\d{2}$/i.test(note) ? "" : note;

  return {
    // Keys with LaTeX in them (schr{\"o}dinger) can't be \cite'd anyway; keep the rest.
    key: key.replace(/[^A-Za-z0-9_:.\-+/]/g, ""),
    type: citeType,
    title: text("title"),
    authors: bibNames(f.author || f.editor),
    date,
    container,
    volume: text("volume"),
    issue: text("number", "issue"),
    pages: text("pages"),
    publisher: text("publisher", "school", "institution", "organization"),
    doi: normalizeDoi(raw("doi")) || normalizeDoi(url) || (arxivId ? `10.48550/arXiv.${arxivId}` : ""),
    isbn: raw("isbn"),
    url: url || (arxivId ? `https://arxiv.org/abs/${arxivId}` : ""),
    pdfUrl: "",
    abstract: text("abstract").slice(0, 5000),
    tags: [...new Set(text("keywords").split(/[,;]/).map((t) => t.trim()).filter(Boolean))],
    notes,
  };
}

// Parses a .bib file into { citations, errors }. Entries without a title are reported
// in `errors` rather than imported.
function readBibFile(text) {
  const { entries, errors } = parseBibTeX(text);
  const citations = [];
  for (const entry of entries) {
    const c = bibEntryToCitation(entry);
    if (c.title) citations.push(c);
    else errors.push(`“${entry.key || "@" + entry.type}” has no title, so it was skipped.`);
  }
  return { citations, errors };
}

if (typeof module !== "undefined") module.exports = { latexToText, parseBibTeX, bibEntryToCitation, readBibFile, bibName };
