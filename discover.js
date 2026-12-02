// Finding similar papers.
//
// Google Scholar has no API and blocks automated requests, so Citer asks two free
// scholarly databases instead and links out to Google Scholar for searching by hand:
//   - OpenAlex "related works": papers on the same topics, from any year.
//   - Semantic Scholar recommendations: an AI model's picks, weighted toward the newest
//     research. Given several papers (a whole project), it recommends from all of them.
// Both are looked up by DOI or arXiv ID, falling back to a title search.
//
// Results are normalized to:
// { title, authors: [name], year, date, venue, doi, url, pdfUrl, citedBy, abstract, sharedBy }
// where `date` is "YYYY-MM-DD" when known, else "YYYY".

const S2_API = "https://api.semanticscholar.org";
const OA_API = "https://api.openalex.org";
const S2_FIELDS = "title,authors,year,publicationDate,venue,externalIds,citationCount,openAccessPdf,url,abstract";
const OA_SELECT = "id,doi,title,publication_year,publication_date,authorships,primary_location,cited_by_count,open_access";
const RESULT_LIMIT = 20;

// Google Scholar search for a title, for checking a source or following its "Cited by".
const scholarUrl = (title) => `https://scholar.google.com/scholar?q=${encodeURIComponent(`"${title}"`)}`;

class LookupError extends Error {}

async function getJson(url, init = {}, retries = 1) {
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new LookupError("couldn't connect");
  }
  if (res.status === 429 && retries > 0) {
    await new Promise((r) => setTimeout(r, 2000));
    return getJson(url, init, retries - 1);
  }
  if (res.status === 404) return null;
  if (res.status === 429) throw new LookupError("too many requests right now; try again in a minute");
  if (!res.ok) throw new LookupError(`request failed (${res.status})`);
  return res.json();
}

const titleWords = (t) => String(t || "").toLowerCase().replace(/<[^>]*>/g, "").match(/[\p{L}\p{N}]+/gu) || [];
// True when two titles name the same work: the same words in the same order, ignoring
// punctuation and capitalization. Long titles (6+ words) may differ by 10%, e.g. a
// dropped subtitle word. Short titles must match exactly, since "Why is the sky blue?"
// and "Why the sky is blue" are different works.
function sameTitle(a, b) {
  const x = titleWords(a);
  const y = titleWords(b);
  if (!x.length || !y.length) return false;
  if (x.join(" ") === y.join(" ")) return true;
  if (Math.min(x.length, y.length) < 6) return false;
  const ySet = new Set(y);
  const shared = new Set(x.filter((w) => ySet.has(w))).size;
  return shared / Math.max(new Set(x).size, ySet.size) >= 0.9;
}

function arxivIdOf(c) {
  return (
    String(c.doi || "").match(/^10\.48550\/arxiv\.(.+)$/i)?.[1] ||
    String(c.url || "").match(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5}|[a-z\-]+\/\d{7})/i)?.[1] ||
    ""
  );
}

// ---------- Semantic Scholar ----------

function s2IdOf(c) {
  const arxiv = arxivIdOf(c);
  if (arxiv) return `ARXIV:${arxiv}`;
  return c.doi ? `DOI:${c.doi}` : "";
}

async function s2PaperId(c) {
  const id = s2IdOf(c);
  if (id || !c.title) return id;
  const data = await getJson(`${S2_API}/graph/v1/paper/search/match?query=${encodeURIComponent(c.title)}&fields=title`);
  const hit = data?.data?.[0];
  return hit && sameTitle(hit.title, c.title) ? hit.paperId : "";
}

function fromS2(p) {
  const arxiv = p.externalIds?.ArXiv;
  return {
    title: p.title || "",
    authors: (p.authors || []).map((a) => a.name).filter(Boolean),
    year: p.year || "",
    date: p.publicationDate || (p.year ? String(p.year) : ""),
    venue: p.venue || (arxiv ? "arXiv" : ""),
    doi: p.externalIds?.DOI || (arxiv ? `10.48550/arXiv.${arxiv}` : ""),
    url: arxiv ? `https://arxiv.org/abs/${arxiv}` : p.url || "",
    pdfUrl: p.openAccessPdf?.url || "",
    citedBy: p.citationCount ?? null,
    abstract: p.abstract || "",
  };
}

async function s2Similar(c) {
  const id = await s2PaperId(c);
  if (!id) throw new LookupError("this source isn't in Semantic Scholar");
  const data = await getJson(`${S2_API}/recommendations/v1/papers/forpaper/${encodeURI(id)}?limit=${RESULT_LIMIT}&fields=${S2_FIELDS}`);
  if (!data) throw new LookupError("this source isn't in Semantic Scholar");
  return (data.recommendedPapers || []).map(fromS2);
}

async function s2ForSet(list) {
  const ids = [...new Set(list.map(s2IdOf).filter(Boolean))].slice(0, 100);
  if (!ids.length) throw new LookupError("none of these sources has a DOI or arXiv ID");
  const data = await getJson(`${S2_API}/recommendations/v1/papers?limit=${RESULT_LIMIT}&fields=${S2_FIELDS}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ positivePaperIds: ids }),
  });
  return (data?.recommendedPapers || []).map(fromS2);
}

// ---------- OpenAlex ----------

const oaShortId = (id) => String(id).split("/").pop();

async function oaWork(c) {
  if (c.doi) {
    const work = await getJson(`${OA_API}/works/doi:${encodeURI(c.doi)}?select=id,title,related_works`);
    if (work) return work;
  }
  if (!c.title) return null;
  const data = await getJson(`${OA_API}/works?search=${encodeURIComponent(c.title)}&per-page=3&select=id,title,related_works`);
  return (data?.results || []).find((w) => sameTitle(w.title, c.title)) || null;
}

function fromOA(w) {
  const loc = w.primary_location || {};
  const doi = (w.doi || "").replace(/^https?:\/\/doi\.org\//i, "");
  return {
    title: stripTags(w.title || ""),
    authors: (w.authorships || []).map((a) => a.author?.display_name).filter(Boolean),
    year: w.publication_year || "",
    date: w.publication_date || (w.publication_year ? String(w.publication_year) : ""),
    venue: loc.source?.display_name || "",
    doi,
    url: loc.landing_page_url || (doi ? doiUrl(doi) : w.id),
    pdfUrl: w.open_access?.oa_url || loc.pdf_url || "",
    citedBy: w.cited_by_count ?? null,
    abstract: "",
  };
}

// Fetches works by OpenAlex id, keeping the given order.
async function oaFetch(ids) {
  ids = ids.slice(0, 50);
  if (!ids.length) return [];
  const data = await getJson(`${OA_API}/works?filter=openalex:${ids.join("|")}&per-page=${ids.length}&select=${OA_SELECT}`);
  const byId = new Map((data?.results || []).map((w) => [oaShortId(w.id), w]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

async function oaSimilar(c) {
  const work = await oaWork(c);
  if (!work) throw new LookupError("this source isn't in OpenAlex");
  return (await oaFetch((work.related_works || []).map(oaShortId).slice(0, RESULT_LIMIT))).map(fromOA);
}

// Works that OpenAlex lists as related to several sources in the set, most shared first.
async function oaForSet(list) {
  const withDoi = list.filter((c) => c.doi).slice(0, 25);
  if (!withDoi.length) throw new LookupError("none of these sources has a DOI");
  const works = [];
  for (let i = 0; i < withDoi.length; i += 5) {
    const batch = await Promise.allSettled(withDoi.slice(i, i + 5).map(oaWork));
    for (const r of batch) if (r.status === "fulfilled" && r.value) works.push(r.value);
  }
  if (!works.length) throw new LookupError("none of these sources is in OpenAlex");
  const own = new Set(works.map((w) => oaShortId(w.id)));
  const counts = new Map();
  for (const w of works) {
    for (const id of (w.related_works || []).map(oaShortId)) if (!own.has(id)) counts.set(id, (counts.get(id) || 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, RESULT_LIMIT);
  const fetched = await oaFetch(top.map(([id]) => id));
  return fetched.map((w) => ({ ...fromOA(w), sharedBy: counts.get(oaShortId(w.id)) }));
}

// ---------- Search ----------

const SEARCH_PAGE_SIZE = 25;
const SEARCH_SORTS = { relevance: "", newest: "&sort=publication_date:desc", cited: "&sort=cited_by_count:desc" };

// Searches OpenAlex by topic, title, author or abstract words. A pasted DOI finds that
// exact paper. Returns { total, items }.
// journalIds limits the search to papers published in those OpenAlex sources.
async function searchPapers(query, { sort = "relevance", page = 1, journalIds = null } = {}) {
  const q = query.trim();
  const doi = normalizeDoi(q);
  const inJournals = journalIds ? `,primary_location.source.id:${journalIds.join("|")}` : "";
  if (doi && q.length <= doi.length + 20) {
    if (inJournals) {
      const data = await getJson(`${OA_API}/works?filter=doi:${encodeURIComponent(doi)}${inJournals}&select=${OA_SELECT}`);
      const items = (data?.results || []).map(fromOA);
      return { total: items.length, items };
    }
    const work = await getJson(`${OA_API}/works/doi:${encodeURI(doi)}?select=${OA_SELECT}`);
    return { total: work ? 1 : 0, items: work ? [fromOA(work)] : [] };
  }
  // Some records carry future publication dates; leave them out.
  const url =
    `${OA_API}/works?search=${encodeURIComponent(q)}${SEARCH_SORTS[sort] || ""}` +
    `&filter=to_publication_date:${today()}${inJournals}&per-page=${SEARCH_PAGE_SIZE}&page=${page}&select=${OA_SELECT}`;
  const data = await getJson(url);
  return { total: data?.meta?.count || 0, items: (data?.results || []).map(fromOA).filter((r) => r.title) };
}

// ---------- Journals ----------
//
// A subscribed journal is stored as { id: "S148561398", name, publisher, issn }.

const FEED_PAGE_SIZE = 30;
// Leaves out editorials, corrections, tables of contents and other front matter.
const FEED_TYPES = "type:article|review|preprint|letter";

function fromOASource(s) {
  return {
    id: oaShortId(s.id),
    name: s.display_name || "",
    publisher: s.host_organization_name || "",
    issn: s.issn_l || "",
    type: s.type || "",
    works: s.works_count || 0,
  };
}

// Journals (and conferences and repositories such as arXiv) matching a name or ISSN.
async function searchJournals(query) {
  const q = query.trim();
  const issn = q.match(/^\d{4}-?\d{3}[\dXx]$/) ? q.replace(/^(\d{4})-?/, "$1-").toUpperCase() : "";
  const filter = issn ? `filter=issn:${issn}` : `search=${encodeURIComponent(q)}`;
  const data = await getJson(`${OA_API}/sources?${filter}&per-page=10&select=id,display_name,host_organization_name,issn_l,type,works_count`);
  return (data?.results || []).map(fromOASource).filter((s) => s.works > 0);
}

// Newest papers from the given journals: { total, items }.
async function journalFeed(journalIds, page = 1) {
  if (!journalIds.length) return { total: 0, items: [] };
  const filter = `primary_location.source.id:${journalIds.join("|")},to_publication_date:${today()},${FEED_TYPES}`;
  const data = await getJson(
    `${OA_API}/works?filter=${filter}&sort=publication_date:desc&per-page=${FEED_PAGE_SIZE}&page=${page}&select=${OA_SELECT}`
  );
  return { total: data?.meta?.count || 0, items: (data?.results || []).map(fromOA).filter((r) => r.title) };
}

// How many papers the journals have published after `sinceDate` (YYYY-MM-DD).
async function countJournalPapersSince(journalIds, sinceDate) {
  const next = new Date(Date.parse(sinceDate) + 86400000).toISOString().slice(0, 10);
  if (!journalIds.length || next > today()) return 0;
  const filter = `primary_location.source.id:${journalIds.join("|")},from_publication_date:${next},to_publication_date:${today()},${FEED_TYPES}`;
  const data = await getJson(`${OA_API}/works?filter=${filter}&per-page=1&select=id`);
  return data?.meta?.count || 0;
}

// The journals your saved sources were published in, most used first:
// [{ ...journal, count }].
async function journalsInLibrary(citations) {
  const dois = [...new Set(citations.map((c) => c.doi).filter((d) => d && !/[|,]/.test(d)))].slice(0, 100);
  const counts = new Map();
  for (let i = 0; i < dois.length; i += 50) {
    const batch = dois.slice(i, i + 50).map(encodeURI).join("|");
    const data = await getJson(`${OA_API}/works?filter=doi:${batch}&per-page=50&select=primary_location`);
    for (const w of data?.results || []) {
      const s = w.primary_location?.source;
      if (!s?.id) continue;
      const id = oaShortId(s.id);
      const entry = counts.get(id) || { id, name: s.display_name, publisher: s.host_organization_name || "", issn: s.issn_l || "", type: s.type || "", count: 0 };
      entry.count++;
      counts.set(id, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

// ---------- Public API ----------

// Runs both databases at once. Each part comes back as { items } or { error }.
async function settle(promise) {
  try {
    return { items: (await promise).filter((r) => r.title) };
  } catch (err) {
    return { error: err instanceof LookupError ? err.message : "something went wrong" };
  }
}

const similarCache = new Map();

// Papers similar to one source: { related, recent }.
function findSimilar(c) {
  const key = c.doi || c.title;
  if (!similarCache.has(key)) {
    similarCache.set(
      key,
      Promise.all([settle(oaSimilar(c)), settle(s2Similar(c))]).then(([related, recent]) => ({ related, recent }))
    );
  }
  return similarCache.get(key);
}

// Papers suggested by a whole set of sources (a project): { related, recent }.
async function suggestForSet(list) {
  const [related, recent] = await Promise.all([settle(oaForSet(list)), settle(s2ForSet(list))]);
  return { related, recent };
}

// Turns a result into a citation, using the DOI registry for full details when possible.
async function resultToCitation(r) {
  const fallback = {
    type: "article",
    title: r.title,
    authors: r.authors.map(parseName).filter(Boolean),
    date: r.year ? String(r.year) : "",
    container: r.venue,
    doi: r.doi,
    url: r.url,
    pdfUrl: r.pdfUrl,
    abstract: r.abstract,
  };
  if (!r.doi) return fallback;
  try {
    const c = await lookupDoi(r.doi);
    return { ...c, url: c.url || r.url, pdfUrl: r.pdfUrl, abstract: c.abstract || r.abstract };
  } catch {
    return fallback;
  }
}
