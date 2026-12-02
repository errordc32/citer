// The library page: every saved citation as a cite-tab card, organized by project and
// tag, with copying, editing and export.
const ALL = "*";

const $ = (id) => document.getElementById(id);
const cardsEl = $("cards");
const emptyEl = $("empty");
const searchInput = $("search");
const sortSelect = $("sort");
const styleSelect = $("style");
const exportSelect = $("export");
const dialog = $("edit-dialog");
const editForm = $("edit-form");
const editFields = $("edit-fields");
const editProject = $("edit-project");
const editNote = $("edit-note");

let store;
const view = { project: ALL, tag: "" };
// Id of the citation open in the edit dialog, or null when adding a new one.
let editingId = null;

renderFields(editFields);
for (const [value, name] of Object.entries(STYLES)) styleSelect.add(new Option(name, value));

// ---------- Helpers ----------

const projectExists = (id) => store.projects.some((p) => p.id === id);
// Citations whose project was deleted count as unfiled.
const projectOf = (c) => (projectExists(c.project) ? c.project : "");
const projectName = (id) => store.projects.find((p) => p.id === id)?.name || "Unfiled";
const byId = (id) => store.citations.find((c) => c.id === id);
const removeWhere = (list, test) => {
  const i = list.findIndex(test);
  if (i >= 0) list.splice(i, 1);
};

let toastTimer;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2200);
}

// "Smith", "Smith & Lee", "Smith, Lee & Park", "Smith et al."
function shortAuthors(list = []) {
  const names = list.map((a) => a.literal || a.family);
  if (names.length > 3) return `${names[0]} et al.`;
  if (names.length > 1) return `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;
  return names[0] || "";
}

const SORTS = {
  added: (a, b) => b.index - a.index,
  author: (a, b) => (surname(a.c.authors?.[0] || {}) || a.c.title).localeCompare(surname(b.c.authors?.[0] || {}) || b.c.title),
  year: (a, b) => parseDate(b.c.date).y - parseDate(a.c.date).y || b.index - a.index,
  title: (a, b) => (a.c.title || "").localeCompare(b.c.title || ""),
};

function searchText(c) {
  return [
    c.title,
    (c.authors || []).map(authorToText).join(" "),
    c.container,
    c.publisher,
    c.date,
    c.doi,
    c.key,
    (c.tags || []).join(" "),
    c.notes,
    (c.quotes || []).map((q) => q.text).join(" "),
  ]
    .join(" ")
    .toLowerCase();
}

// Citations in the current project, tag and search, in the chosen order.
function visible() {
  const terms = searchInput.value.toLowerCase().split(/\s+/).filter(Boolean);
  return store.citations
    .map((c, index) => ({ c, index }))
    .filter(({ c }) => view.project === ALL || projectOf(c) === view.project)
    .filter(({ c }) => !view.tag || (c.tags || []).includes(view.tag))
    .filter(({ c }) => !terms.length || terms.every((t) => searchText(c).includes(t)))
    .sort(SORTS[sortSelect.value] || SORTS.added)
    .map(({ c }) => c);
}

// ---------- Rendering ----------

function renderSidebar() {
  const counts = new Map();
  for (const c of store.citations) counts.set(projectOf(c), (counts.get(projectOf(c)) || 0) + 1);
  const entries = [
    [ALL, "All sources", store.citations.length],
    ...store.projects.map((p) => [p.id, p.name, counts.get(p.id) || 0]),
  ];
  if (counts.get("")) entries.push(["", "Unfiled", counts.get("")]);
  $("project-list").innerHTML = entries
    .map(
      ([id, name, n]) =>
        `<button type="button" class="nav-item${view.project === id ? " active" : ""}" data-project="${esc(id)}">
          <span>${esc(name)}</span><span class="nav-count">${n}</span></button>`
    )
    .join("");

  const tagCounts = new Map();
  for (const c of store.citations) {
    if (view.project !== ALL && projectOf(c) !== view.project) continue;
    for (const t of c.tags || []) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
  }
  const tags = [...tagCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  $("tag-list").innerHTML = tags.length
    ? tags
        .map(([t, n]) => `<button type="button" class="chip${view.tag === t ? " active" : ""}" data-tag="${esc(t)}">${esc(t)} <span class="chip-n">${n}</span></button>`)
        .join("")
    : '<span class="muted small">Tags you add show up here.</span>';
}

function renderHead(count) {
  const realProject = view.project !== ALL && view.project !== "";
  $("view-title").textContent = view.project === ALL ? "All sources" : projectName(view.project);
  $("view-actions").innerHTML = realProject
    ? `<button type="button" class="link" data-project-action="rename">Rename</button>
       <button type="button" class="link danger" data-project-action="delete">Delete project</button>`
    : "";
  const filters = [view.tag && `tag “${view.tag}”`, searchInput.value.trim() && `“${searchInput.value.trim()}”`].filter(Boolean);
  const note = $("filter-note");
  note.hidden = !filters.length;
  note.innerHTML = filters.length
    ? `${count} matching ${filters.map(esc).join(" and ")} · <button type="button" class="link" id="clear-filters">Clear</button>`
    : "";
  const n = store.citations.length;
  $("count").textContent = `${n} source${n === 1 ? "" : "s"} · ${store.projects.length} project${store.projects.length === 1 ? "" : "s"}`;
}

function cardHtml(c) {
  const style = styleSelect.value;
  const { html } = formatCitation(c, style);
  const short = inText(c, style);
  const year = parseDate(c.date).y;
  const url = safeUrl(c.url);
  const pdf = safeUrl(c.pdfUrl);
  const doi = c.doi ? doiUrl(c.doi) : "";
  const byline = [esc(shortAuthors(c.authors)), c.container && `<i>${esc(c.container)}</i>`].filter(Boolean).join(" · ");
  const projectOptions = [...store.projects.map((p) => [p.id, p.name]), ["", "Unfiled"]]
    .map(([id, name]) => `<option value="${esc(id)}"${projectOf(c) === id ? " selected" : ""}>${esc(name)}</option>`)
    .join("");
  const quotes = c.quotes || [];
  const title = url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(c.title || "Untitled")}</a>`
    : esc(c.title || "Untitled");

  return `<article class="card" id="cite-${esc(c.id)}" data-id="${esc(c.id)}">
    <div class="card-top">
      <span class="badge">${esc(TYPES[c.type] || "Source")}</span>
      ${year ? `<span class="year">${year}</span>` : ""}
      <span class="spacer"></span>
      <select class="move" data-action="move" aria-label="Project">${projectOptions}</select>
    </div>
    <h3>${title}</h3>
    ${byline ? `<p class="byline">${byline}</p>` : ""}
    <div class="links">
      ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">Original ↗</a>` : ""}
      ${doi ? `<a href="${esc(doi)}" target="_blank" rel="noopener" title="${esc(c.doi)}">DOI ↗</a>` : ""}
      ${pdf ? `<a href="${esc(pdf)}" target="_blank" rel="noopener">PDF ↗</a>` : ""}
      ${c.title ? `<a href="${esc(scholarUrl(c.title))}" target="_blank" rel="noopener" title="Search Google Scholar for this title">Scholar ↗</a>` : ""}
      ${c.key ? `<span class="key" title="BibTeX cite key">${esc(c.key)}</span>` : ""}
    </div>
    <div class="citation">${html}</div>
    <div class="card-actions">
      <button type="button" class="small" data-action="copy">Copy citation</button>
      ${short ? `<button type="button" class="secondary small intext" data-action="copy-intext" title="Copy in-text citation">${esc(short)}</button>` : ""}
      <span class="spacer"></span>
      <button type="button" class="secondary small" data-action="similar">Find similar</button>
      <button type="button" class="secondary small" data-action="edit">Edit</button>
      <button type="button" class="secondary small danger" data-action="delete">Delete</button>
    </div>
    ${c.tags?.length ? `<div class="tags">${c.tags.map((t) => `<button type="button" class="chip" data-tag="${esc(t)}">${esc(t)}</button>`).join("")}</div>` : ""}
    ${c.notes ? `<p class="notes">${esc(c.notes)}</p>` : ""}
    ${
      quotes.length
        ? `<details class="quotes"><summary>${quotes.length} quote${quotes.length === 1 ? "" : "s"}</summary>
          ${quotes
            .map(
              (q) => `<div class="quote"><blockquote>${esc(q.text)}</blockquote>
              <div class="quote-actions"><span class="muted">${esc(q.added || "")}</span>
              <button type="button" class="link" data-action="copy-quote" data-quote="${esc(q.id)}">Copy with citation</button>
              <button type="button" class="link danger" data-action="delete-quote" data-quote="${esc(q.id)}">Remove</button></div></div>`
            )
            .join("")}</details>`
        : ""
    }
    ${c.abstract ? `<details class="abstract"><summary>Abstract</summary><p>${esc(c.abstract)}</p></details>` : ""}
  </article>`;
}

function render() {
  if (view.project !== ALL && view.project !== "" && !projectExists(view.project)) view.project = ALL;
  const list = visible();
  renderSidebar();
  renderHead(list.length);
  cardsEl.innerHTML = list.map(cardHtml).join("");
  emptyEl.hidden = list.length > 0;
  emptyEl.textContent = store.citations.length
    ? "Nothing matches. Try another project, tag or search."
    : "No sources yet. Open an article, paper or web page and click the Citer icon (Alt+Shift+C) to save it.";
}

// ---------- Sidebar and toolbar ----------

$("project-list").addEventListener("click", (e) => {
  const item = e.target.closest("[data-project]");
  if (!item) return;
  view.project = item.dataset.project;
  view.tag = "";
  render();
});

function onTagClick(e) {
  const chip = e.target.closest("[data-tag]");
  if (!chip) return false;
  view.tag = view.tag === chip.dataset.tag ? "" : chip.dataset.tag;
  render();
  return true;
}
$("tag-list").addEventListener("click", onTagClick);

$("filter-note").addEventListener("click", (e) => {
  if (e.target.id !== "clear-filters") return;
  view.tag = "";
  searchInput.value = "";
  render();
});

$("new-project-btn").addEventListener("click", async () => {
  const name = prompt("New project name")?.trim();
  if (!name) return;
  const created = { id: crypto.randomUUID(), name };
  store.projects = await updateProjects((list) => list.push(created));
  view.project = created.id;
  view.tag = "";
  render();
});

$("view-actions").addEventListener("click", async (e) => {
  const action = e.target.dataset.projectAction;
  const project = store.projects.find((p) => p.id === view.project);
  if (!action || !project) return;
  if (action === "rename") {
    const name = prompt("Rename project", project.name)?.trim();
    if (!name) return;
    store.projects = await updateProjects((list) => {
      const p = list.find((x) => x.id === project.id);
      if (p) p.name = name;
    });
  } else {
    const n = store.citations.filter((c) => c.project === project.id).length;
    if (!confirm(`Delete the project “${project.name}”?${n ? ` Its ${n} source${n === 1 ? "" : "s"} will move to Unfiled.` : ""}`)) return;
    store.citations = await updateCitations((list) => {
      for (const c of list) if (c.project === project.id) c.project = "";
    });
    store.projects = await updateProjects((list) => removeWhere(list, (x) => x.id === project.id));
    view.project = ALL;
  }
  render();
});

searchInput.addEventListener("input", render);
sortSelect.addEventListener("change", render);
styleSelect.addEventListener("change", () => {
  saveSettings({ style: styleSelect.value });
  render();
});

$("copy-bib-btn").addEventListener("click", async () => {
  const list = visible();
  if (!list.length) return toast("Nothing to copy.");
  const { html, text } = bibliography(list, styleSelect.value);
  await copyRich(html, text);
  toast(`Copied ${list.length} reference${list.length === 1 ? "" : "s"} (${STYLES[styleSelect.value]}).`);
});

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "citations";

exportSelect.addEventListener("change", () => {
  const kind = exportSelect.value;
  exportSelect.value = "";
  const name = slug(view.project === ALL ? "citer-library" : projectName(view.project));
  if (kind === "json") {
    const backup = { app: "citer", version: 1, exported: new Date().toISOString(), projects: store.projects, citations: store.citations };
    download(`citer-backup-${today()}.json`, JSON.stringify(backup, null, 2), "application/json");
    return;
  }
  const list = visible();
  if (!list.length) return toast("Nothing to export.");
  if (kind === "bib") download(`${name}.bib`, sortForBibliography(list, "apa").map(bibtex).join("\n\n") + "\n", "application/x-bibtex");
  if (kind === "ris") download(`${name}.ris`, list.map(ris).join("\r\n\r\n") + "\r\n", "application/x-research-info-systems");
  if (kind === "csv") download(`${name}.csv`, "﻿" + csv(list, (id) => (projectExists(id) ? projectName(id) : "")), "text/csv");
});

$("import-btn").addEventListener("click", () => $("import-file").click());
$("import-file").addEventListener("change", (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) importFile(file);
});

// A .json file is a Citer backup; anything else is read as BibTeX.
async function importFile(file) {
  const text = await file.text();
  if (/\.json$/i.test(file.name) || /^\s*[[{]/.test(text)) return importBackup(text);
  const { citations, errors } = readBibFile(text);
  if (!citations.length) {
    return toast(errors.length ? `Couldn't read any sources from ${file.name}. ${errors[0]}` : `No BibTeX entries found in ${file.name}.`);
  }
  openImportDialog(citations, errors, file.name);
}

// ---------- BibTeX import dialog ----------

const importDialog = $("import-dialog");
const importSkip = $("import-skip");
const importNewName = $("import-new-name");
const importExisting = $("import-existing");
// Citations read from the file, waiting for the user to pick a project.
let pendingImport = [];

const isDuplicate = (list, c) => Boolean(findDuplicate(list, c) || list.some((x) => sameTitle(x.title, c.title)));
const importTarget = () => importDialog.querySelector('input[name="import-target"]:checked').value;
const setImportTarget = (value) => (importDialog.querySelector(`input[name="import-target"][value="${value}"]`).checked = true);

function updateImportButton() {
  const dupes = pendingImport.filter((c) => isDuplicate(store.citations, c)).length;
  const n = pendingImport.length - (importSkip.checked ? dupes : 0);
  $("import-go").textContent = `Import ${n} source${n === 1 ? "" : "s"}`;
  $("import-go").disabled = n === 0;
}

function openImportDialog(citations, errors, fileName) {
  pendingImport = citations;
  const dupes = citations.filter((c) => isDuplicate(store.citations, c)).length;
  $("import-summary").textContent = `Found ${citations.length} source${citations.length === 1 ? "" : "s"} in ${fileName}.`;

  const errorList = $("import-errors");
  errorList.hidden = !errors.length;
  errorList.innerHTML =
    errors.slice(0, 5).map((m) => `<li>${esc(m)}</li>`).join("") + (errors.length > 5 ? `<li>…and ${errors.length - 5} more.</li>` : "");

  importNewName.value = fileName.replace(/\.(bib|bibtex|txt)$/i, "");
  importExisting.replaceChildren(...store.projects.map((p) => new Option(p.name, p.id)));
  importExisting.value = projectExists(view.project) ? view.project : store.projects[0]?.id || "";
  importDialog.querySelector('input[value="existing"]').disabled = !store.projects.length;
  setImportTarget("new");

  $("import-skip-label").hidden = dupes === 0;
  importSkip.checked = true;
  $("import-skip-text").textContent = `Skip ${dupes} already in your library (same DOI, link or title)`;
  $("import-note").textContent = "";
  updateImportButton();
  importDialog.showModal();
  importNewName.select();
}

importSkip.addEventListener("change", updateImportButton);
importNewName.addEventListener("focus", () => setImportTarget("new"));
importExisting.addEventListener("focus", () => setImportTarget("existing"));
importExisting.addEventListener("change", () => setImportTarget("existing"));
$("import-cancel").addEventListener("click", () => importDialog.close());

$("import-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  let projectId;
  if (importTarget() === "new") {
    const name = importNewName.value.trim();
    if (!name) {
      $("import-note").textContent = "Name the new project.";
      importNewName.focus();
      return;
    }
    const created = { id: crypto.randomUUID(), name };
    store.projects = await updateProjects((list) => list.push(created));
    projectId = created.id;
  } else {
    projectId = importExisting.value;
  }

  const skip = importSkip.checked;
  let added = 0;
  let skipped = 0;
  store.citations = await updateCitations((list) => {
    for (const c of pendingImport) {
      // Checking against the growing list also drops repeats within the file.
      if (skip && isDuplicate(list, c)) {
        skipped++;
        continue;
      }
      const entry = { quotes: [], dateAdded: today(), ...c, id: crypto.randomUUID(), project: projectId };
      if (!entry.key || list.some((x) => x.key === entry.key)) entry.key = uniqueKey({ ...entry, key: "" }, list);
      list.push(entry);
      added++;
    }
  });
  pendingImport = [];
  importDialog.close();
  view.project = projectId;
  view.tag = "";
  searchInput.value = "";
  render();
  toast(`Imported ${added} source${added === 1 ? "" : "s"} into ${projectName(projectId)}${skipped ? `, skipped ${skipped} already here` : ""}.`);
});

// Dropping a .bib or backup file anywhere on the page imports it.
const dropHint = $("drop-hint");
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
let dragDepth = 0;
document.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  dropHint.hidden = false;
});
document.addEventListener("dragleave", (e) => {
  if (hasFiles(e) && --dragDepth <= 0) {
    dragDepth = 0;
    dropHint.hidden = true;
  }
});
document.addEventListener("dragover", (e) => {
  if (hasFiles(e)) e.preventDefault();
});
document.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropHint.hidden = true;
  const file = e.dataTransfer.files[0];
  if (file) importFile(file);
});

async function importBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return toast("That file isn't a Citer backup (invalid JSON).");
  }
  const projects = Array.isArray(data.projects) ? data.projects : [];
  const citations = Array.isArray(data) ? data : Array.isArray(data.citations) ? data.citations : null;
  if (!citations) return toast("That file isn't a Citer backup.");
  store.projects = await updateProjects((list) => {
    for (const p of projects) if (p?.id && p.name && !list.some((x) => x.id === p.id)) list.push({ id: p.id, name: p.name });
  });
  let added = 0;
  store.citations = await updateCitations((list) => {
    for (const c of citations) {
      if (!c || typeof c !== "object" || !c.title || list.some((x) => x.id === c.id)) continue;
      const entry = { quotes: [], tags: [], dateAdded: today(), ...c, id: c.id || crypto.randomUUID() };
      if (!entry.key || list.some((x) => x.key === entry.key)) entry.key = uniqueKey({ ...entry, key: "" }, list);
      list.push(entry);
      added++;
    }
  });
  render();
  toast(`Imported ${added} source${added === 1 ? "" : "s"}${citations.length - added ? ` (${citations.length - added} already here)` : ""}.`);
}

// ---------- Card actions ----------

cardsEl.addEventListener("click", async (e) => {
  if (onTagClick(e)) return;
  const btn = e.target.closest("button[data-action]");
  const card = e.target.closest(".card");
  if (!btn || !card) return;
  const c = byId(card.dataset.id);
  if (!c) return;
  const style = styleSelect.value;

  switch (btn.dataset.action) {
    case "copy": {
      const { html, text } = formatCitation(c, style);
      await copyRich(html, text);
      toast("Citation copied.");
      break;
    }
    case "copy-intext":
      await navigator.clipboard.writeText(inText(c, style));
      toast("In-text citation copied.");
      break;
    case "copy-quote": {
      const q = (c.quotes || []).find((x) => x.id === btn.dataset.quote);
      const cite = inText(c, style === "ieee" || style === "bibtex" ? "apa" : style);
      if (q) await navigator.clipboard.writeText(`“${q.text}” ${cite}`);
      toast("Quote copied with its citation.");
      break;
    }
    case "delete-quote":
      if (!confirm("Remove this quote?")) return;
      store.citations = await updateCitations((list) => {
        const x = list.find((y) => y.id === c.id);
        if (x) x.quotes = (x.quotes || []).filter((q) => q.id !== btn.dataset.quote);
      });
      render();
      break;
    case "edit":
      openEditor(c);
      break;
    case "similar":
      openSimilarFor(c);
      break;
    case "delete":
      if (!confirm(`Delete “${c.title}”? This can't be undone.`)) return;
      store.citations = await updateCitations((list) => removeWhere(list, (x) => x.id === c.id));
      render();
      toast("Deleted.");
      break;
  }
});

cardsEl.addEventListener("change", async (e) => {
  if (e.target.dataset.action !== "move") return;
  const id = e.target.closest(".card").dataset.id;
  const project = e.target.value;
  store.citations = await updateCitations((list) => {
    const c = list.find((x) => x.id === id);
    if (c) c.project = project;
  });
  render();
  toast(`Moved to ${projectName(project)}.`);
});

// ---------- Edit dialog ----------

function openEditor(c) {
  editingId = c?.id || null;
  $("edit-title").textContent = c ? "Edit citation" : "Add a citation";
  editProject.replaceChildren(...store.projects.map((p) => new Option(p.name, p.id)), new Option("Unfiled", ""));
  editProject.value = c ? projectOf(c) : view.project === ALL ? store.settings.project : view.project;
  if (!projectExists(editProject.value)) editProject.value = "";
  fillFields(editFields, c || { type: "article", authors: [], tags: [] });
  editFields.querySelector("details.more").open = false;
  editNote.textContent = c ? "" : "Paste a DOI and click Look up to fill everything in.";
  dialog.showModal();
  field(editFields, c ? "title" : "doi").focus();
}

$("add-btn").addEventListener("click", () => openEditor(null));
$("edit-cancel").addEventListener("click", () => dialog.close());

editFields.addEventListener("click", async (e) => {
  if (e.target.dataset.action !== "lookup") return;
  editNote.textContent = "Looking up DOI…";
  try {
    const registry = await lookupDoi(field(editFields, "doi").value);
    const merged = mergeLookup(readFields(editFields), registry);
    fillFields(editFields, merged, FIELD_DEFS.map((d) => d.name).filter((n) => !["tags", "notes", "key"].includes(n)));
    editNote.textContent = "Filled from the DOI registry.";
  } catch (err) {
    editNote.textContent = err.message;
  }
});

editForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = readFields(editFields);
  if (!data.title) {
    editNote.textContent = "A title is required.";
    field(editFields, "title").focus();
    return;
  }
  const saved = await saveCitation({ ...data, id: editingId || undefined, project: editProject.value });
  store.citations = (await chrome.storage.local.get("citations")).citations || [];
  dialog.close();
  render();
  toast(editingId ? "Saved." : "Added.");
  if (!editingId) flash(saved.id);
});

// ---------- Similar papers panel ----------

const panel = $("similar-panel");
const panelBody = $("similar-body");
const panelProject = $("similar-project");
// Results shown in the panel, indexed by each result's data-i.
let panelResults = [];
// Note saved with sources added from the panel, saying where they came from.
let panelProvenance = "";
let panelRun = 0;

// The saved citation matching a search result, by DOI or title.
function inLibrary(r) {
  const doi = (r.doi || "").toLowerCase();
  return store.citations.find((c) => (doi && (c.doi || "").toLowerCase() === doi) || sameTitle(c.title, r.title));
}

function resultHtml(r) {
  const i = panelResults.push(r) - 1;
  const have = inLibrary(r);
  const authors = r.authors.length > 3 ? `${r.authors.slice(0, 3).join(", ")} et al.` : r.authors.join(", ");
  const meta = [
    esc(authors),
    r.year,
    r.venue && `<i>${esc(r.venue)}</i>`,
    r.citedBy != null && `cited by ${Number(r.citedBy).toLocaleString()}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const url = safeUrl(r.url);
  const pdf = safeUrl(r.pdfUrl);
  const link = (href, text, title = "") =>
    `<a href="${esc(href)}" target="_blank" rel="noopener"${title ? ` title="${esc(title)}"` : ""}>${text}</a>`;
  return `<div class="result" data-i="${i}">
    ${url ? link(url, esc(r.title)).replace("<a ", '<a class="result-title" ') : `<span class="result-title">${esc(r.title)}</span>`}
    ${meta ? `<p class="meta">${meta}</p>` : ""}
    ${r.sharedBy > 1 ? `<p class="shared">Related to ${r.sharedBy} of your sources</p>` : ""}
    ${r.abstract ? `<details><summary>Abstract</summary><p>${esc(r.abstract)}</p></details>` : ""}
    <div class="result-actions">
      ${
        have
          ? `<button type="button" class="secondary small" data-action="goto" data-id="${esc(have.id)}">In library</button>`
          : `<button type="button" class="small" data-action="save-result">+ Save</button>`
      }
      ${r.doi ? link(doiUrl(r.doi), "DOI ↗") : ""}
      ${pdf ? link(pdf, "Free copy ↗", "Open-access version") : ""}
      ${link(scholarUrl(r.title), "Scholar ↗", "Search Google Scholar for this title")}
    </div>
  </div>`;
}

function sectionHtml(heading, sub, part) {
  let inner;
  if (part.error) inner = `<p class="muted">Couldn't get these: ${esc(part.error)}.</p>`;
  else if (!part.items.length) inner = '<p class="muted">No results.</p>';
  else inner = part.items.map(resultHtml).join("");
  return `<section><h3>${heading}</h3><p class="section-sub">${sub}</p>${inner}</section>`;
}

async function openPanel({ eyebrow, title, scholar, project, provenance, run }) {
  const token = ++panelRun;
  $("similar-eyebrow").textContent = eyebrow;
  $("similar-title").textContent = title;
  const scholarLink = $("similar-scholar");
  scholarLink.hidden = !scholar;
  if (scholar) scholarLink.href = scholarUrl(title);
  panelProject.replaceChildren(...store.projects.map((p) => new Option(p.name, p.id)), new Option("Unfiled", ""));
  panelProject.value = projectExists(project) ? project : "";
  panelProvenance = provenance;
  panelResults = [];
  panelBody.innerHTML = '<p class="muted loading">Searching OpenAlex and Semantic Scholar…</p>';
  panel.hidden = false;
  document.body.classList.add("drawer-open");

  const { related, recent } = await run();
  if (token !== panelRun) return;
  panelBody.innerHTML =
    sectionHtml("Related works", "From OpenAlex: papers on the same topics, any year.", related) +
    sectionHtml("Recent research", "From Semantic Scholar: recommended papers, newest first.", recent);
  panelBody.scrollTop = 0;
}

function openSimilarFor(c) {
  openPanel({
    eyebrow: "Similar to",
    title: c.title,
    scholar: true,
    project: projectOf(c),
    provenance: `Found as similar to “${c.title}”.`,
    run: () => findSimilar(c),
  });
}

$("suggest-btn").addEventListener("click", () => {
  const list = visible();
  if (!list.length) return toast("No sources here to suggest from.");
  const name = view.project === ALL ? "your library" : projectName(view.project);
  openPanel({
    eyebrow: `Suggested from ${list.length} source${list.length === 1 ? "" : "s"} in`,
    title: name,
    scholar: false,
    project: view.project === ALL ? store.settings.project : view.project,
    provenance: `Suggested for ${name}.`,
    run: () => suggestForSet(list),
  });
});

// Keep the panel's top edge at the bottom of the header, whatever the zoom level.
const topbar = document.querySelector(".topbar");
new ResizeObserver(() => document.documentElement.style.setProperty("--topbar-h", `${topbar.offsetHeight}px`)).observe(topbar);

function closePanel() {
  panelRun++;
  panel.hidden = true;
  document.body.classList.remove("drawer-open");
}
$("similar-close").addEventListener("click", closePanel);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !panel.hidden && !dialog.open) closePanel();
});

panelBody.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  if (btn.dataset.action === "goto") {
    flash(btn.dataset.id);
    return;
  }
  if (btn.dataset.action !== "save-result") return;
  const r = panelResults[btn.closest(".result").dataset.i];
  btn.disabled = true;
  btn.textContent = "Saving…";
  const citation = await resultToCitation(r);
  const saved = await saveCitation({ ...citation, project: panelProject.value, tags: [], notes: panelProvenance });
  btn.outerHTML = `<button type="button" class="secondary small" data-action="goto" data-id="${esc(saved.id)}">In library</button>`;
  toast(`Saved to ${projectName(panelProject.value)}.`);
});

// ---------- Live updates and deep links ----------

// The popup may save while this page is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.citations) store.citations = changes.citations.newValue || [];
  if (changes.projects) store.projects = changes.projects.newValue || [];
  if ((changes.citations || changes.projects) && !dialog.open) render();
});

// library.html#<id> (from the popup's "Open library") scrolls to that cite-tab.
function flash(id) {
  let el = document.getElementById(`cite-${id}`);
  if (!el && byId(id)) {
    view.project = ALL;
    view.tag = "";
    searchInput.value = "";
    render();
    el = document.getElementById(`cite-${id}`);
  }
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1800);
}

// library.html#similar=<id> also opens that source's similar papers.
function handleHash() {
  const hash = location.hash.slice(1);
  if (!hash) return;
  const similar = hash.startsWith("similar=");
  const id = similar ? hash.slice("similar=".length) : hash;
  flash(id);
  if (similar && byId(id)) openSimilarFor(byId(id));
}
window.addEventListener("hashchange", handleHash);

(async () => {
  store = await loadStore();
  styleSelect.value = store.settings.style in STYLES ? store.settings.style : "apa";
  render();
  handleHash();
})();
