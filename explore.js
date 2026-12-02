// The Tracker tab (called Explore in the code): a paper search box, with the newest papers
// from the journals you subscribe to underneath while it's empty. A menu on the search box
// limits searches to those journals, or one of them, or searches every paper.
//
// Storage:
//   journals:        [{ id, name, publisher, issn }]  subscribed journals (OpenAlex sources)
//   journalsSeenAt:  "YYYY-MM-DD"  when the feed was last viewed; papers published after
//                    it are marked New and counted on the tab
//   searchScope:     "all" | "journals" | a journal id  what the search box searches
const exploreQ = $("explore-q");
const exploreProject = $("explore-project");
const journalsSection = $("journals");
const feedList = $("feed-list");
const feedStatus = $("feed-status");
const feedFilterEl = $("feed-filter");
const feedMore = $("feed-more");
const manageBtn = $("manage-journals");
const manager = $("journal-manager");
const journalQ = $("journal-q");
const journalResults = $("journal-results");
const searchSection = $("search-results");
const searchList = $("search-list");
const searchMore = $("search-more");
const searchSort = $("search-sort");
const scopeSelect = $("search-scope");

let journals = [];
// The last-visit date in effect for this page view (papers after it are New).
let seenAt = "";
let newCount = 0;
const feed = { filter: ALL, page: 1, token: 0, loadedFor: "" };
const search = { query: "", key: "", page: 1, token: 0 };
let searchScope = "all";
// Journals shown in the manager, by id, so Subscribe knows which one was clicked.
const journalRows = new Map();
let librarySuggestions = null;

// Read right away so the Explore tab can show how many new papers are waiting.
const exploreData = (async () => {
  const data = await chrome.storage.local.get(["journals", "journalsSeenAt", "searchScope"]);
  journals = data.journals || [];
  seenAt = data.journalsSeenAt || "";
  searchScope = data.searchScope || "all";
  renderScopeOptions();
  // The project tracker this feed replaced kept its results here.
  chrome.storage.local.remove(["tracker", "trackerDismissed"]);
  if (journals.length && seenAt) {
    try {
      newCount = await countJournalPapersSince(journals.map((j) => j.id), seenAt);
    } catch {
      newCount = 0;
    }
  }
  updateExploreBadge();
})();

const explorePickedProject = () => exploreProject.value;

function renderExploreProjects() {
  if (!store) return;
  const current = exploreProject.value || store.settings.project;
  exploreProject.replaceChildren(...store.projects.map((p) => new Option(p.name, p.id)), new Option("Unfiled", ""));
  exploreProject.value = projectExists(current) ? current : "";
}

function updateExploreBadge() {
  const badge = $("explore-badge");
  badge.hidden = !newCount;
  badge.textContent = newCount > 99 ? "99+" : String(newCount);
  badge.title = `${newCount} new paper${newCount === 1 ? "" : "s"} in your journals`;
}

async function showExplore() {
  if (!store) return;
  await exploreData;
  renderExploreProjects();
  if (exploreQ.value.trim()) return;
  renderJournals();
  if (!journals.length) openManager();
  loadFeed();
  exploreQ.focus();
}

// ---------- Feed ----------

function renderJournals() {
  // The journal dropdown appears once there's more than one journal to choose between.
  feedFilterEl.hidden = journals.length < 2;
  feedFilterEl.replaceChildren(
    new Option(`All journals (${journals.length})`, ALL),
    ...journals.map((j) => new Option(j.name, j.id))
  );
  feedFilterEl.value = journals.some((j) => j.id === feed.filter) ? feed.filter : ALL;
  renderScopeOptions();
  renderSubscribed();
}

async function loadFeed({ more = false } = {}) {
  if (feed.filter !== ALL && !journals.some((j) => j.id === feed.filter)) feed.filter = ALL;
  const ids = feed.filter === ALL ? journals.map((j) => j.id) : [feed.filter];
  const key = ids.join("|");
  if (!ids.length) {
    feedStatus.textContent = "";
    feedList.innerHTML = '<p class="empty">Subscribe to journals above and their newest papers will appear here.</p>';
    feedMore.hidden = true;
    return;
  }
  if (!more && key === feed.loadedFor) return;

  const token = ++feed.token;
  if (more) {
    feed.page++;
    feedMore.disabled = true;
  } else {
    feed.page = 1;
    feed.loadedFor = key;
    feedList.innerHTML = '<p class="empty">Loading the newest papers…</p>';
    feedMore.hidden = true;
  }

  let res;
  try {
    res = await journalFeed(ids, feed.page);
  } catch (err) {
    if (token !== feed.token) return;
    feed.loadedFor = "";
    feedStatus.textContent = `Couldn't load the feed: ${err.message}.`;
    if (!more) feedList.innerHTML = "";
    feedMore.disabled = false;
    return;
  }
  if (token !== feed.token) return;
  feedMore.disabled = false;

  const html = res.items
    .map((r) =>
      resultHtml(
        { ...r, provenance: `From the newest papers in ${r.venue || "a subscribed journal"} (Tracker).` },
        { showDate: true, isNew: Boolean(seenAt) && r.date > seenAt, similar: true }
      )
    )
    .join("");
  if (more) feedList.insertAdjacentHTML("beforeend", html);
  else feedList.innerHTML = html || '<p class="empty">No recent papers found for these journals.</p>';

  const n = journals.length;
  feedStatus.textContent =
    `Newest papers from ${feed.filter === ALL ? `${n} journal${n === 1 ? "" : "s"}` : journals.find((j) => j.id === feed.filter)?.name}, newest first.` +
    (newCount && feed.filter === ALL ? ` ${newCount.toLocaleString()} new since your last visit.` : "");
  const shown = feedList.querySelectorAll(".result").length;
  feedMore.hidden = !res.items.length || shown >= res.total;

  // Viewing the full feed counts as a visit; the New marks stay until the page reloads.
  if (!more && feed.filter === ALL) {
    await chrome.storage.local.set({ journalsSeenAt: today() });
    $("explore-badge").hidden = true;
  }
}

feedFilterEl.addEventListener("change", () => {
  feed.filter = feedFilterEl.value;
  loadFeed();
});
feedMore.addEventListener("click", () => loadFeed({ more: true }));

// ---------- Managing journals ----------

function journalRowHtml(j, note = "") {
  journalRows.set(j.id, j);
  const subscribed = journals.some((s) => s.id === j.id);
  const meta = [
    j.publisher,
    j.issn && `ISSN ${j.issn}`,
    j.type && j.type !== "journal" && j.type,
    j.works && `${Number(j.works).toLocaleString()} papers`,
    note,
  ]
    .filter(Boolean)
    .map(esc)
    .join(" · ");
  return `<div class="journal-row" data-jid="${esc(j.id)}">
    <div class="journal-info"><span class="journal-name">${esc(j.name)}</span>${meta ? `<span class="meta">${meta}</span>` : ""}</div>
    ${
      subscribed
        ? '<button type="button" class="secondary small" data-journal-action="unsubscribe">Unsubscribe</button>'
        : '<button type="button" class="small" data-journal-action="subscribe">Subscribe</button>'
    }
  </div>`;
}

function renderSubscribed() {
  $("journal-subscribed").innerHTML = journals.length
    ? journals.map((j) => journalRowHtml(j)).join("")
    : '<p class="muted small">None yet. Find a journal above, or pick one you already cite below.</p>';
  if (librarySuggestions) {
    const list = librarySuggestions.filter((j) => !journals.some((s) => s.id === j.id)).slice(0, 8);
    $("journal-suggest-wrap").hidden = !list.length;
    $("journal-suggest").innerHTML = list.map((j) => journalRowHtml(j, `in ${j.count} of your sources`)).join("");
  }
  // Refresh Subscribe/Unsubscribe on any search results showing.
  for (const row of journalResults.querySelectorAll(".journal-row")) row.outerHTML = journalRowHtml(journalRows.get(row.dataset.jid));
}

async function openManager() {
  manager.hidden = false;
  manageBtn.setAttribute("aria-expanded", "true");
  manageBtn.textContent = "Done";
  journalQ.focus();
  if (!librarySuggestions && store.citations.some((c) => c.doi)) {
    try {
      librarySuggestions = await journalsInLibrary(store.citations);
    } catch {
      librarySuggestions = [];
    }
    renderSubscribed();
  }
}

function closeManager() {
  manager.hidden = true;
  manageBtn.setAttribute("aria-expanded", "false");
  manageBtn.textContent = "Manage journals";
}

manageBtn.addEventListener("click", () => (manager.hidden ? openManager() : closeManager()));

let journalTimer;
let journalToken = 0;
journalQ.addEventListener("input", () => {
  clearTimeout(journalTimer);
  const q = journalQ.value.trim();
  if (!q) {
    journalToken++;
    journalResults.innerHTML = "";
    return;
  }
  journalTimer = setTimeout(async () => {
    const token = ++journalToken;
    journalResults.innerHTML = '<p class="muted small">Searching…</p>';
    let found;
    try {
      found = await searchJournals(q);
    } catch (err) {
      if (token === journalToken) journalResults.innerHTML = `<p class="muted small">Search failed: ${esc(err.message)}.</p>`;
      return;
    }
    if (token !== journalToken) return;
    journalResults.innerHTML = found.length
      ? found.map((j) => journalRowHtml(j)).join("")
      : `<p class="muted small">No journals match “${esc(q)}”.</p>`;
  }, 350);
});

manager.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-journal-action]");
  if (!btn) return;
  const j = journalRows.get(btn.closest(".journal-row").dataset.jid);
  if (!j) return;
  if (btn.dataset.journalAction === "subscribe") {
    if (!journals.some((s) => s.id === j.id)) journals.push({ id: j.id, name: j.name, publisher: j.publisher, issn: j.issn });
    toast(`Subscribed to ${j.name}.`);
  } else {
    journals = journals.filter((s) => s.id !== j.id);
    toast(`Unsubscribed from ${j.name}.`);
  }
  await chrome.storage.local.set({ journals });
  renderJournals();
  loadFeed();
});

// ---------- Search ----------

let searchTimer;

// The journals a search is limited to, or null to search every paper. A single journal
// that has since been unsubscribed falls back to all of them.
function scopeJournals() {
  if (searchScope === "all") return null;
  const one = journals.find((j) => j.id === searchScope);
  return one ? [one] : journals;
}

// Rebuilt whenever subscriptions change, so the menu lists the current journals.
function renderScopeOptions() {
  const one = journals.some((j) => j.id === searchScope);
  if (searchScope !== "all" && searchScope !== "journals" && !one) searchScope = "journals";
  const options = [new Option("All papers", "all"), new Option(journals.length ? `All my journals (${journals.length})` : "My journals", "journals")];
  if (journals.length > 1) {
    const group = document.createElement("optgroup");
    group.label = "One journal";
    group.append(...journals.map((j) => new Option(j.name, j.id)));
    options.push(group);
  }
  scopeSelect.replaceChildren(...options);
  scopeSelect.value = searchScope;
  scopeSelect.title = scopeSelect.selectedOptions[0]?.text || "";
  const limited = scopeJournals();
  exploreQ.placeholder = !limited
    ? "Search all papers by topic, title, author or DOI…"
    : limited.length === 1
      ? `Search papers in ${limited[0].name}…`
      : "Search papers in your subscribed journals…";
}

function setScope(scope) {
  searchScope = scope;
  chrome.storage.local.set({ searchScope: scope });
  renderScopeOptions();
}

scopeSelect.addEventListener("change", () => {
  setScope(scopeSelect.value);
  exploreQ.focus();
  if (exploreQ.value.trim()) runSearch();
});

// Identifies a search, so the same one isn't run twice in a row.
const searchKey = () =>
  [exploreQ.value.trim(), searchSort.value, (scopeJournals() || []).map((j) => j.id).join("|") || "all"].join(" / ");

function journalsLabel(list) {
  return list.length === 1 ? list[0].name : `your ${list.length} journals`;
}

function showSearchOrFeed() {
  const searching = Boolean(exploreQ.value.trim());
  journalsSection.hidden = searching;
  searchSection.hidden = !searching;
  if (!searching) {
    search.query = "";
    search.key = "";
    search.token++;
    renderJournals();
    loadFeed();
  }
  return searching;
}

exploreQ.addEventListener("input", () => {
  clearTimeout(searchTimer);
  if (showSearchOrFeed()) searchTimer = setTimeout(() => runSearch(), 450);
});
exploreQ.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  clearTimeout(searchTimer);
  if (showSearchOrFeed()) runSearch({ force: true });
});
searchSort.addEventListener("change", () => runSearch({ force: true }));
searchMore.addEventListener("click", () => runSearch({ more: true }));

async function runSearch({ more = false, force = false } = {}) {
  const q = exploreQ.value.trim();
  if (!q) return;
  const key = searchKey();
  if (!more && !force && key === search.key) return;
  const limited = scopeJournals();
  const inJournals = Boolean(limited);
  const where = inJournals ? journalsLabel(limited) : "";
  const token = ++search.token;

  if (!more && inJournals && !limited.length) {
    Object.assign(search, { query: q, key: "", page: 1 });
    $("search-title").textContent = `Results for “${q}”`;
    $("search-status").textContent = "";
    searchList.innerHTML = `<p class="empty">You haven't subscribed to any journals yet.
      <button type="button" class="link" data-scope-switch="all">Search all papers</button>, or clear the search and use
      <b>Manage journals</b> to subscribe.</p>`;
    searchMore.hidden = true;
    return;
  }

  if (more) {
    search.page++;
    searchMore.disabled = true;
  } else {
    Object.assign(search, { query: q, key, page: 1 });
    $("search-title").textContent = inJournals ? `Results for “${q}” in ${where}` : `Results for “${q}”`;
    $("search-status").textContent = "Searching…";
    searchList.innerHTML = '<p class="empty">Searching…</p>';
    searchMore.hidden = true;
  }

  let res;
  try {
    res = await searchPapers(q, {
      sort: searchSort.value,
      page: search.page,
      journalIds: inJournals ? limited.map((j) => j.id) : null,
    });
  } catch (err) {
    if (token !== search.token) return;
    search.key = "";
    $("search-status").textContent = `Search failed: ${err.message}.`;
    if (!more) searchList.innerHTML = "";
    searchMore.disabled = false;
    return;
  }
  if (token !== search.token) return;
  searchMore.disabled = false;

  const provenance = `Found by searching the Tracker for “${q}”${inJournals ? ` in ${where}` : ""}.`;
  const html = res.items.map((r) => resultHtml({ ...r, provenance }, { similar: true, showDate: inJournals })).join("");
  if (more) searchList.insertAdjacentHTML("beforeend", html);
  else
    searchList.innerHTML =
      html ||
      (inJournals
        ? `<p class="empty">No papers in ${esc(where)} match “${esc(q)}”.
            <button type="button" class="link" data-scope-switch="all">Search all papers</button></p>`
        : `<p class="empty">No papers match “${esc(q)}”. Try fewer or different words.</p>`);
  const shown = searchList.querySelectorAll(".result").length;
  $("search-status").textContent = res.total
    ? `${res.total.toLocaleString()} paper${res.total === 1 ? "" : "s"} found${inJournals ? ` in ${where}` : ""} · showing ${shown} · from OpenAlex`
    : "";
  searchMore.hidden = !res.items.length || shown >= res.total;
}

searchList.addEventListener("click", (e) => {
  const scope = e.target.closest("[data-scope-switch]")?.dataset.scopeSwitch;
  if (!scope) return;
  setScope(scope);
  runSearch();
});
