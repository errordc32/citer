// Looks up a DOI's registered metadata through doi.org content negotiation. That returns
// CSL-JSON from whichever agency registered the DOI (Crossref for most journals,
// DataCite for arXiv and data repositories), so one request covers all of them.
async function lookupDoi(doi) {
  const clean = normalizeDoi(doi);
  if (!clean) throw new Error("That doesn't look like a DOI (10.xxxx/…).");
  const path = clean.split("/").map(encodeURIComponent).join("/");
  let res;
  try {
    res = await fetch(`https://doi.org/${path}`, {
      headers: { Accept: "application/vnd.citationstyles.csl+json" },
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new Error("Couldn't reach doi.org.");
  }
  if (res.status === 404) throw new Error("DOI not found.");
  if (!res.ok) throw new Error(`DOI lookup failed (${res.status}).`);
  return cslToCitation(await res.json());
}

const CSL_TYPES = {
  "article-journal": "article",
  "article-magazine": "article",
  article: "article",
  "posted-content": "article",
  "article-newspaper": "webpage",
  "paper-conference": "conference",
  "proceedings-article": "conference",
  book: "book",
  monograph: "book",
  "edited-book": "book",
  chapter: "chapter",
  "book-chapter": "chapter",
  "entry-encyclopedia": "chapter",
  "entry-dictionary": "chapter",
  thesis: "thesis",
  dissertation: "thesis",
  report: "report",
  dataset: "report",
  webpage: "webpage",
  "post-weblog": "webpage",
};

const stripTags = (s) =>
  new DOMParser().parseFromString(String(s || ""), "text/html").documentElement.textContent.replace(/\s+/g, " ").trim();

function cslToCitation(csl) {
  const str = (v) => String((Array.isArray(v) ? v[0] : v) ?? "").trim();
  const issued = csl.issued || csl["published-print"] || csl["published-online"] || csl.published || csl.created;
  const date = (issued?.["date-parts"]?.[0] || [])
    .filter(Boolean)
    .map((n, i) => (i ? String(n).padStart(2, "0") : String(n)))
    .join("-");
  const authors = (csl.author?.length ? csl.author : csl.editor || [])
    .map((a) => (a.family ? { family: a.family, given: a.given || "" } : a.literal || a.name ? { literal: a.literal || a.name } : null))
    .filter(Boolean);
  const type = CSL_TYPES[csl.type] || (csl["container-title"] ? "article" : "webpage");
  const publisher = str(csl.publisher);
  // Preprints have no journal; show the server ("arXiv", "bioRxiv") instead.
  const container = stripTags(str(csl["container-title"])) || (csl.type === "posted-content" || /arxiv/i.test(publisher) ? str(csl.institution?.[0]?.name) || publisher : "");
  const title = stripTags(str(csl.title));
  const subtitle = stripTags(str(csl.subtitle));
  // The registry's URL is usually just the DOI link again; the DOI covers that.
  const url = /^https?:\/\/(dx\.)?doi\.org\//i.test(str(csl.URL)) ? "" : str(csl.URL);
  return {
    type,
    title: subtitle && !title.includes(subtitle) ? `${title.replace(/[:.]\s*$/, "")}: ${subtitle}` : title,
    authors,
    date,
    container,
    volume: str(csl.volume),
    issue: str(csl.issue),
    pages: str(csl.page).replace(/-/g, "–"),
    publisher: type === "article" ? "" : publisher,
    doi: normalizeDoi(csl.DOI) || "",
    isbn: str(csl.ISBN),
    url,
    abstract: stripTags(csl.abstract).replace(/^abstract\s*/i, "").slice(0, 3000),
  };
}

// Turns a page-reader result ({ authors: [{ name, org }], date as written, … }) into a
// citation draft.
function draftToCitation(draft) {
  return {
    ...draft,
    authors: (draft.authors || []).map((a) => (a.org ? { literal: a.name } : parseName(a.name))).filter(Boolean),
    date: normDate(draft.date),
    doi: normalizeDoi(draft.doi),
  };
}

// For tabs the page reader can't run in (PDFs, browser pages): what the URL and tab
// title alone say.
function draftFromTab(tab) {
  const url = tab.url || "";
  let decoded = url;
  try {
    decoded = decodeURI(url);
  } catch {}
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {}
  const isPdf = /\.pdf($|[?#])|\/pdf\//i.test(url);
  const arxiv = decoded.match(/arxiv\.org\/(?:abs|pdf|html)\/([a-z\-]+(?:\.[A-Z]{2})?\/\d{7}|\d{4}\.\d{4,5})/i)?.[1];
  const doi = arxiv
    ? `10.48550/arXiv.${arxiv}`
    : normalizeDoi(decoded.replace(/[?#].*$/, "")).replace(/(\.pdf|\/(full|abstract|pdf|epdf|pdfdirect))$/i, "");
  const fileName = decodeURIComponent(url.split(/[?#]/)[0].split("/").pop() || "").replace(/\.pdf$/i, "");
  return {
    type: doi ? "article" : "webpage",
    title: (tab.title && tab.title !== url ? tab.title : fileName).replace(/\.pdf$/i, ""),
    authors: [],
    date: "",
    container: arxiv ? "arXiv" : host,
    doi,
    url: arxiv ? `https://arxiv.org/abs/${arxiv}` : url,
    pdfUrl: isPdf ? url : "",
    source: isPdf ? "PDF link" : "tab title",
  };
}
