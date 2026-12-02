// Everything lives in chrome.storage.local:
//   citations: [citation]          (see cite.js for the shape)
//   projects:  [{ id, name }]
//   settings:  { style, project }  (last citation style and project used)
// The popup and the library can both be open, so every write re-reads the latest list
// first instead of saving a stale copy.

async function loadStore() {
  const data = await chrome.storage.local.get(["citations", "projects", "settings"]);
  const store = {
    citations: data.citations || [],
    projects: data.projects || [],
    settings: { style: "apa", project: "", ...data.settings },
  };
  if (!store.projects.length) {
    store.projects.push({ id: crypto.randomUUID(), name: "General" });
    await chrome.storage.local.set({ projects: store.projects });
  }
  if (!store.projects.some((p) => p.id === store.settings.project)) store.settings.project = store.projects[0].id;
  // Older saves kept DataCite's "10.48550/ARXIV.…" spelling.
  if (store.citations.some((c) => c.doi && normalizeDoi(c.doi) !== c.doi)) {
    store.citations = await updateCitations((list) => {
      for (const c of list) if (c.doi && normalizeDoi(c.doi)) c.doi = normalizeDoi(c.doi);
    });
  }
  return store;
}

// Applies `mutate` to the freshly read list under `key`, saves it, and returns the list.
async function updateList(key, mutate) {
  const { [key]: list = [] } = await chrome.storage.local.get(key);
  mutate(list);
  await chrome.storage.local.set({ [key]: list });
  return list;
}

const updateCitations = (mutate) => updateList("citations", mutate);
const updateProjects = (mutate) => updateList("projects", mutate);

async function saveSettings(patch) {
  const { settings = {} } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({ settings: { ...settings, ...patch } });
}

// Saves a citation (new or existing, matched by id), assigning a unique cite key.
// `quote`, if given, is appended to its quotes. Returns the saved citation.
async function saveCitation(citation, quote = "") {
  let saved;
  await updateCitations((list) => {
    let existing = list.find((c) => c.id === citation.id);
    if (!existing) {
      existing = { id: crypto.randomUUID(), quotes: [], tags: [], dateAdded: today() };
      list.push(existing);
    }
    const { id } = existing;
    Object.assign(existing, citation, { id });
    // Keep the key once set so \cite{…} in a paper keeps working; generate one when it's
    // blank or already taken by another citation.
    const wanted = (citation.key || "").trim();
    existing.key = wanted && !list.some((c) => c !== existing && c.key === wanted) ? wanted : uniqueKey(existing, list);
    if (quote) existing.quotes = [...(existing.quotes || []), { id: crypto.randomUUID(), text: quote, added: today() }];
    saved = existing;
  });
  return saved;
}

// Ignores protocol, "www.", trailing slashes, fragments and tracking parameters.
function normalizeUrl(u) {
  try {
    const url = new URL(u);
    for (const p of [...url.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|src$)/i.test(p)) url.searchParams.delete(p);
    return (url.hostname.replace(/^www\./, "") + url.pathname.replace(/\/+$/, "") + url.search).toLowerCase();
  } catch {
    return "";
  }
}

// The saved citation for the same DOI or page, if any.
function findDuplicate(citations, { doi, url, pdfUrl }) {
  const d = (doi || "").toLowerCase();
  const urls = new Set([normalizeUrl(url), normalizeUrl(pdfUrl)].filter(Boolean));
  return citations.find(
    (c) => (d && (c.doi || "").toLowerCase() === d) || urls.has(normalizeUrl(c.url)) || (c.pdfUrl && urls.has(normalizeUrl(c.pdfUrl)))
  );
}
