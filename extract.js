// Injected into the active tab via chrome.scripting.executeScript, so it must be fully
// self-contained (nothing outside this function exists in the page).
//
// Returns a draft citation from what the page publishes about itself, most trusted first:
//   1. Google Scholar / Highwire tags (citation_title, citation_author, citation_doi…),
//      which nearly every journal, preprint server, repository and PubMed provide.
//   2. Dublin Core and PRISM tags (DC.title, prism.doi…).
//   3. schema.org JSON-LD (ScholarlyArticle, Book, NewsArticle…), used by news sites,
//      blogs and many publishers.
//   4. Open Graph and plain meta tags (og:title, author…), then the page title.
// Authors come back as [{ name, org }]; dates come back as written (cite.js normalizes).
// Returns null for PDFs shown in Chrome's viewer, which have no readable metadata.
function extractCitation() {
  if (document.contentType === "application/pdf") return null;

  const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const decode = (s) => clean(new DOMParser().parseFromString(String(s ?? ""), "text/html").documentElement.textContent);
  const host = location.hostname.replace(/^www\./, "");

  // ---- meta tags: lowercased name/property -> all values, in page order ----
  const metaMap = new Map();
  for (const el of document.querySelectorAll("meta[content]")) {
    const key = (el.getAttribute("name") || el.getAttribute("property") || el.getAttribute("itemprop") || "").trim().toLowerCase();
    const value = clean(el.getAttribute("content"));
    if (!key || !value) continue;
    if (!metaMap.has(key)) metaMap.set(key, []);
    metaMap.get(key).push(value);
  }
  const all = (...names) => {
    for (const n of names) if (metaMap.get(n)?.length) return metaMap.get(n);
    return [];
  };
  const one = (...names) => all(...names)[0] || "";

  // ---- schema.org JSON-LD: keep the most citation-like node ----
  const LD_RANK = ["scholarlyarticle", "medicalscholarlyarticle", "article", "newsarticle", "reportagenewsarticle", "analysisnewsarticle", "blogposting", "techarticle", "report", "thesis", "chapter", "book", "dataset", "webpage", "creativework"];
  const ldNodes = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try {
      data = JSON.parse(script.textContent);
    } catch {
      continue;
    }
    const stack = [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        stack.push(...node);
        continue;
      }
      if (node["@graph"]) stack.push(node["@graph"]);
      if (node.mainEntity) stack.push(node.mainEntity);
      const types = [].concat(node["@type"] || []).map((t) => String(t).toLowerCase());
      const rank = Math.min(...types.map((t) => LD_RANK.indexOf(t)).filter((r) => r >= 0));
      if (Number.isFinite(rank)) ldNodes.push({ node, rank, types });
    }
  }
  ldNodes.sort((a, b) => a.rank - b.rank);
  const ld = ldNodes[0]?.node || {};
  const ldTypes = ldNodes[0]?.types || [];
  const ldName = (v) => {
    v = Array.isArray(v) ? v[0] : v;
    return decode(typeof v === "string" ? v : v?.name || "");
  };
  const ldPeople = (v) =>
    [].concat(v || []).flatMap((p) => {
      if (typeof p === "string") return [{ name: decode(p), org: false }];
      if (!p || typeof p !== "object") return [];
      const org = /organization|corporation|newsmedia/i.test([].concat(p["@type"] || "").join(" "));
      const name = p.familyName ? [p.familyName, p.givenName].filter(Boolean).join(", ") : p.name;
      return name ? [{ name: decode(name), org }] : [];
    });

  // ---- identifiers ----
  const DOI_RE = /10\.\d{4,9}\/[^\s"<>?#&]+/;
  const findDoi = (s) => (String(s || "").match(DOI_RE)?.[0] || "").replace(/[.,;)\]]+$/, "");
  let href = location.href;
  try {
    href = decodeURI(href);
  } catch {}
  const doiFromUrl = () => {
    if (!/(^|\.)doi\.org$/.test(location.hostname) && !/\/doi\//i.test(location.pathname)) return "";
    return findDoi(href).replace(/\/(full|abstract|pdf|epdf|pdfdirect|epub|html)$/i, "");
  };
  const ldIdentifiers = [].concat(ld.identifier || [], ld.sameAs || [], ld["@id"] || []).map((x) => (typeof x === "object" ? x.value || x["@id"] || x.url : x));
  const arxivId =
    one("citation_arxiv_id") ||
    (host.endsWith("arxiv.org") && location.pathname.match(/\/(?:abs|pdf|html)\/([a-z\-]+(?:\.[A-Z]{2})?\/\d{7}|\d{4}\.\d{4,5})/i)?.[1]) ||
    "";
  const doi =
    findDoi(one("citation_doi", "bepress_citation_doi", "prism.doi", "dc.identifier.doi", "eprints.doi")) ||
    findDoi(all("dc.identifier", "dcterms.identifier").find((v) => DOI_RE.test(v))) ||
    findDoi(ldIdentifiers.find((v) => DOI_RE.test(String(v)))) ||
    doiFromUrl() ||
    (arxivId ? `10.48550/arXiv.${arxivId}` : "");

  // ---- site name and title ----
  // "Citation - Wikipedia" -> "Wikipedia", when the page has no site-name tag.
  const titleSuffix = (document.title.match(/\s(?:[|–—·•]|-)\s+([^|–—·•-]{2,40})$/) || [])[1]?.trim() || "";
  const siteName = one("og:site_name", "application-name", "al:ios:app_name") || titleSuffix || ldName(ld.publisher) || host;
  const isSite = (part) => {
    const p = part.toLowerCase().replace(/\s+/g, "");
    const s = siteName.toLowerCase().replace(/\s+/g, "");
    const h = host.split(".").slice(-2, -1)[0] || host;
    return p.length >= 3 && (p === s || s.includes(p) || p.includes(h));
  };
  // "Some headline | The Site" -> "Some headline"
  const stripSite = (t) => {
    let m;
    while ((m = t.match(/^(.*\S)\s+[|\-–—·•:]\s+([^|–—·•]+)$/)) && isSite(m[2])) t = m[1];
    if ((m = t.match(/^([^|–—·•]+?)\s+[|–—·•]\s+(.+)$/)) && isSite(m[1])) t = m[2];
    return t;
  };
  let title = one("citation_title", "dc.title", "dcterms.title", "prism.title");
  let source = title ? "citation tags" : "";
  if (!title && (ld.headline || ld.name)) {
    // Some sites put a summary in `headline` (Wikipedia) and others the site in `name`;
    // prefer whichever also appears in the tab title.
    const candidates = [ld.headline, ld.name].map(ldName).filter(Boolean);
    const shown = (one("og:title") + " " + document.title).toLowerCase();
    title = candidates.find((t) => shown.includes(t.toLowerCase())) || candidates[0];
    source = "schema.org data";
  }
  if (!title) {
    title = stripSite(one("og:title", "twitter:title") || clean(document.querySelector("h1")?.innerText) || document.title);
    source = one("og:title") ? "page metadata" : "page title";
  }

  // ---- type ----
  let type = "webpage";
  if (one("citation_conference_title", "citation_conference")) type = "conference";
  else if (one("citation_dissertation_institution", "citation_dissertation_name")) type = "thesis";
  else if (one("citation_technical_report_institution", "citation_technical_report_number")) type = "report";
  else if (one("citation_book_title", "citation_inbook_title")) type = "chapter";
  else if (one("citation_journal_title", "prism.publicationname") || arxivId) type = "article";
  else if (one("citation_isbn")) type = "book";
  else if (ldTypes.some((t) => t.includes("scholarly"))) type = "article";
  else if (ldTypes.includes("book")) type = "book";
  else if (ldTypes.includes("chapter")) type = "chapter";
  else if (ldTypes.includes("thesis")) type = "thesis";
  else if (ldTypes.includes("report")) type = "report";
  else if (doi && metaMap.has("citation_title")) type = "article";

  // ---- authors ----
  const splitNames = (s) =>
    s
      .replace(/^by\s+/i, "")
      .split(/\s*;\s*|\s+and\s+|\s*&\s*/)
      .map(clean)
      .filter((n) => n && n.length < 100 && !/^https?:/i.test(n));
  let authors = [];
  const scholar = all("citation_author");
  if (scholar.length) authors = scholar.map((name) => ({ name, org: false }));
  else if (one("citation_authors")) authors = splitNames(one("citation_authors")).map((name) => ({ name, org: false }));
  else if (all("dc.creator", "dcterms.creator").length) authors = all("dc.creator", "dcterms.creator").map((name) => ({ name, org: false }));
  if (!authors.length) authors = ldPeople(ld.author || ld.creator);
  if (!authors.length) {
    const named = all("author", "article:author", "parsely-author", "sailthru.author", "byl").flatMap(splitNames);
    authors = [...new Set(named)].map((name) => ({ name, org: false }));
  }
  if (!authors.length && type === "webpage") {
    const el = document.querySelector('[rel="author"], [itemprop="author"] [itemprop="name"], [itemprop="author"], .byline__name, .author-name, .byline a');
    const t = clean(el?.innerText);
    if (t && t.length < 80) authors = splitNames(t).map((name) => ({ name, org: false }));
  }

  // ---- date ----
  const date =
    one("citation_publication_date", "citation_date", "citation_cover_date", "citation_online_date", "prism.publicationdate", "dc.date", "dcterms.issued", "dcterms.date", "dc.date.issued") ||
    clean(ld.datePublished || ld.dateCreated || "") ||
    one("article:published_time", "og:published_time", "parsely-pub-date", "pubdate", "date", "sailthru.date") ||
    clean(document.querySelector("time[datetime]")?.getAttribute("datetime"));

  // ---- container, publisher, pages ----
  const ldContainer = ldName(ld.isPartOf?.isPartOf || ld.isPartOf);
  let container =
    one("citation_journal_title", "citation_conference_title", "citation_book_title", "citation_inbook_title", "prism.publicationname", "citation_series_title") ||
    (arxivId ? "arXiv" : "") ||
    (type === "webpage" ? siteName : ldContainer);
  if (["book", "thesis", "report"].includes(type)) container = one("citation_series_title");

  const publisher =
    one("citation_dissertation_institution", "citation_technical_report_institution", "citation_publisher", "dc.publisher", "dcterms.publisher") ||
    (type === "webpage" ? "" : ldName(ld.publisher));

  const first = one("citation_firstpage") || clean(ld.pageStart);
  const last = one("citation_lastpage") || clean(ld.pageEnd);
  const pages = first && last && first !== last ? `${first}–${last}` : first || clean(ld.pagination);

  const url = (() => {
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    try {
      if (canonical && new URL(canonical).hostname.replace(/^www\./, "") === host) return canonical;
    } catch {}
    return location.href.replace(/#.*$/, "");
  })();

  return {
    type,
    title: clean(title),
    authors,
    date,
    container,
    volume: one("citation_volume", "prism.volume") || clean(ld.volumeNumber),
    issue: one("citation_issue", "prism.number") || clean(ld.issueNumber),
    pages,
    publisher,
    doi,
    isbn: one("citation_isbn") || clean([].concat(ld.isbn || [])[0]),
    url,
    pdfUrl: one("citation_pdf_url"),
    abstract: (one("citation_abstract", "dc.description", "dcterms.abstract") || decode(ld.abstract || ld.description) || one("description", "og:description")).slice(0, 3000),
    quote: clean(window.getSelection()?.toString()).slice(0, 5000),
    source,
  };
}
