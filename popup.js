// The toolbar popup: reads the current page into a cite-tab form, completes it from the
// DOI registry, and saves it to a project.
const NEW_PROJECT = "__new__";

const form = document.getElementById("cite-form");
const fieldsRoot = document.getElementById("fields");
const projectSelect = document.getElementById("project");
const newProjectLabel = document.getElementById("new-project-label");
const newProjectInput = document.getElementById("new-project");
const quoteInput = document.getElementById("quote");
const styleSelect = document.getElementById("style");
const preview = document.getElementById("preview");
const copyBtn = document.getElementById("copy-btn");
const copyInTextBtn = document.getElementById("copy-intext-btn");
const saveBtn = document.getElementById("save-btn");
const rereadBtn = document.getElementById("reread-btn");
const similarBtn = document.getElementById("similar-btn");
const noteEl = document.getElementById("note");
const countEl = document.getElementById("count");

let store;
// Id of the saved citation being edited (when this page is already in the library).
let editId = null;
// Fields the user typed in; a DOI lookup that finishes later won't overwrite them.
const dirty = new Set();
let lookupToken = 0;
// Settles once the page is read and the DOI lookup is done (or gave up), so pressing
// Enter right after opening the popup saves the complete entry.
let ready = Promise.resolve();

renderFields(fieldsRoot);
for (const [value, name] of Object.entries(STYLES)) styleSelect.add(new Option(name, value));

const setNote = (msg) => (noteEl.textContent = msg);
const projectName = (id) => store.projects.find((p) => p.id === id)?.name || "Unfiled";

function renderCount() {
  const n = store.citations.length;
  countEl.textContent = `${n} source${n === 1 ? "" : "s"} saved`;
}

function renderProjects(selected) {
  projectSelect.replaceChildren(
    ...store.projects.map((p) => new Option(p.name, p.id)),
    new Option("Unfiled", ""),
    new Option("+ New project…", NEW_PROJECT)
  );
  projectSelect.value = selected;
  newProjectLabel.hidden = projectSelect.value !== NEW_PROJECT;
}

projectSelect.addEventListener("change", () => {
  const isNew = projectSelect.value === NEW_PROJECT;
  newProjectLabel.hidden = !isNew;
  if (isNew) newProjectInput.focus();
  else saveSettings({ project: projectSelect.value });
});

// The citation as it would be saved now (form values over the stored entry, if any).
function currentCitation() {
  const existing = editId && store.citations.find((c) => c.id === editId);
  return { ...existing, ...readFields(fieldsRoot), dateAdded: existing?.dateAdded || today() };
}

function renderPreview() {
  const c = currentCitation();
  const style = styleSelect.value;
  const empty = !c.title;
  copyBtn.disabled = empty;
  if (empty) {
    preview.innerHTML = '<span class="muted">The formatted citation appears here.</span>';
    copyInTextBtn.hidden = true;
    return;
  }
  preview.innerHTML = formatCitation(c, style).html;
  const short = inText(c, style);
  copyInTextBtn.hidden = !short;
  copyInTextBtn.textContent = `Copy ${short}`;
  copyInTextBtn.title = `Copy the in-text citation ${short}`;
}

fieldsRoot.addEventListener("input", (e) => {
  if (e.target.name) dirty.add(e.target.name);
  renderPreview();
});
fieldsRoot.addEventListener("change", renderPreview);

styleSelect.addEventListener("change", () => {
  saveSettings({ style: styleSelect.value });
  renderPreview();
});

copyBtn.addEventListener("click", async () => {
  const { html, text } = formatCitation(currentCitation(), styleSelect.value);
  await copyRich(html, text);
  setNote("Citation copied.");
});

copyInTextBtn.addEventListener("click", async () => {
  await navigator.clipboard.writeText(inText(currentCitation(), styleSelect.value));
  setNote("In-text citation copied.");
});

// Fills the form from the DOI registry. Automatic lookups skip fields the user edited;
// clicking "Look up" replaces every bibliographic field.
async function runLookup(doi, { auto = false, base = "" } = {}) {
  const token = ++lookupToken;
  setNote(auto ? `${base}. Checking the DOI registry…` : "Looking up DOI…");
  let registry;
  try {
    registry = await lookupDoi(doi);
  } catch (err) {
    if (token === lookupToken) setNote(auto ? `${base}. (DOI lookup: ${err.message})` : err.message);
    return;
  }
  if (token !== lookupToken) return;
  const merged = mergeLookup(readFields(fieldsRoot), registry);
  const names = FIELD_DEFS.map((d) => d.name).filter((n) => !["tags", "notes", "key"].includes(n) && !(auto && dirty.has(n)));
  fillFields(fieldsRoot, merged, names);
  renderPreview();
  setNote(auto ? `${base}, completed from the DOI registry.` : "Filled from the DOI registry.");
}

fieldsRoot.addEventListener("click", (e) => {
  if (e.target.dataset.action !== "lookup") return;
  const doi = field(fieldsRoot, "doi").value;
  if (!doi.trim()) {
    setNote("Paste a DOI first.");
    field(fieldsRoot, "doi").focus();
    return;
  }
  ready = runLookup(doi);
});

function showExisting(c) {
  editId = c.id;
  dirty.clear();
  fillFields(fieldsRoot, c);
  renderProjects(c.project);
  saveBtn.textContent = "Update cite-tab";
  similarBtn.hidden = false;
  renderPreview();
}

async function readPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let draft = null;
  try {
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractCitation });
    draft = injection?.result || null;
  } catch {
    // PDFs, the Web Store and browser pages can't be scripted; use the tab's URL.
  }
  return draftToCitation(draft || draftFromTab(tab));
}

async function fillFromPage() {
  rereadBtn.disabled = true;
  setNote("Reading page…");
  let page;
  try {
    page = await readPage();
  } catch {
    setNote("Can't read this page. Fill in the fields or paste a DOI and click Look up.");
    return;
  } finally {
    rereadBtn.disabled = false;
  }

  const { quote, source, ...c } = page;
  quoteInput.value = quote || "";

  const duplicate = findDuplicate(store.citations, c);
  if (duplicate) {
    showExisting(duplicate);
    setNote(`Already saved in ${projectName(duplicate.project)}. Saving updates it${quote ? " and adds the quote" : ""}.`);
    return;
  }

  editId = null;
  dirty.clear();
  fillFields(fieldsRoot, c);
  saveBtn.textContent = "Save cite-tab";
  similarBtn.hidden = true;
  renderPreview();
  const base = `Read from ${source}`;
  setNote(`${base}.`);
  if (c.doi) {
    // Don't make Enter wait more than a few seconds on a slow lookup.
    await Promise.race([runLookup(c.doi, { auto: true, base }), new Promise((r) => setTimeout(r, 4000))]);
  }
}

rereadBtn.addEventListener("click", () => {
  ready = fillFromPage();
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  saveBtn.disabled = true;
  try {
    await ready.catch(() => {});
    const data = readFields(fieldsRoot);
    if (!data.title) {
      setNote("A title is required.");
      field(fieldsRoot, "title").focus();
      return;
    }

    let project = projectSelect.value;
    if (project === NEW_PROJECT) {
      const name = newProjectInput.value.trim();
      if (!name) {
        setNote("Name the new project first.");
        newProjectInput.focus();
        return;
      }
      const created = { id: crypto.randomUUID(), name };
      store.projects = await updateProjects((list) => list.push(created));
      project = created.id;
      newProjectInput.value = "";
      renderProjects(project);
    }
    await saveSettings({ project });

    const quote = quoteInput.value.trim();
    const saved = await saveCitation({ ...data, id: editId || undefined, project }, quote);
    const wasNew = !editId;
    store.citations = (await chrome.storage.local.get("citations")).citations || [];
    editId = saved.id;
    quoteInput.value = "";
    field(fieldsRoot, "key").value = saved.key;
    saveBtn.textContent = "Update cite-tab";
    similarBtn.hidden = false;
    renderCount();
    renderPreview();
    setNote(`${wasNew ? "Saved" : "Updated"} in ${projectName(project)}${quote ? " with your quote" : ""}.`);
  } finally {
    saveBtn.disabled = false;
  }
});

// Ctrl+Enter saves from anywhere, including multi-line fields.
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    form.requestSubmit();
  }
});

similarBtn.addEventListener("click", () => {
  if (editId) chrome.tabs.create({ url: chrome.runtime.getURL("library.html") + `#similar=${editId}` });
});

document.getElementById("library-btn").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("library.html") + (editId ? `#${editId}` : "") });
});

async function init() {
  store = await loadStore();
  styleSelect.value = store.settings.style in STYLES ? store.settings.style : "apa";
  renderProjects(store.settings.project);
  renderCount();
  renderPreview();
  saveBtn.focus();
  await fillFromPage();
}

ready = init();
