// The citation form, shared by the popup and the library's edit dialog. Fields marked
// `more` sit in a collapsed "More fields" section.
const FIELD_DEFS = [
  { name: "type", label: "Type", kind: "select" },
  { name: "date", label: "Date", placeholder: "2024-03-15, 2024-03 or 2024" },
  { name: "title", label: "Title", kind: "textarea", rows: 2, wide: true },
  { name: "authors", label: "Authors", kind: "textarea", rows: 3, wide: true, placeholder: "One per line: Family, Given\n{Organization Name} for groups" },
  { name: "container", label: "Journal" },
  { name: "doi", label: "DOI", placeholder: "10.xxxx/…", button: { action: "lookup", label: "Look up" } },
  { name: "url", label: "URL", wide: true },
  { name: "tags", label: "Tags", wide: true, placeholder: "Comma separated, e.g. methods, chapter 2" },
  { name: "notes", label: "Notes", kind: "textarea", rows: 2, wide: true },
  { name: "volume", label: "Volume", more: true },
  { name: "issue", label: "Issue", more: true },
  { name: "pages", label: "Pages", more: true, placeholder: "123–145" },
  { name: "publisher", label: "Publisher", more: true },
  { name: "isbn", label: "ISBN", more: true },
  { name: "key", label: "Cite key", more: true, placeholder: "Generated on save" },
  { name: "pdfUrl", label: "PDF link", more: true, wide: true },
  { name: "abstract", label: "Abstract", kind: "textarea", rows: 3, more: true, wide: true },
];

const CONTAINER_LABELS = { article: "Journal", conference: "Proceedings / conference", chapter: "Book title", webpage: "Website", book: "Series", report: "Series", thesis: "Series" };
const PUBLISHER_LABELS = { thesis: "University", report: "Institution" };
const NO_SPELLCHECK = new Set(["doi", "url", "pdfUrl", "isbn", "key", "date", "pages"]);

function renderFields(root) {
  const main = document.createElement("div");
  main.className = "grid";
  const more = document.createElement("details");
  more.className = "more";
  more.innerHTML = "<summary>More fields</summary>";
  const moreGrid = document.createElement("div");
  moreGrid.className = "grid";

  for (const def of FIELD_DEFS) {
    const label = document.createElement("label");
    if (def.wide) label.className = "wide";
    const text = document.createElement("span");
    text.className = "label-text";
    text.dataset.for = def.name;
    text.textContent = def.label;
    label.append(text);

    let input;
    if (def.kind === "select") {
      input = document.createElement("select");
      for (const [value, name] of Object.entries(TYPES)) input.add(new Option(name, value));
    } else if (def.kind === "textarea") {
      input = document.createElement("textarea");
      input.rows = def.rows;
    } else {
      input = document.createElement("input");
    }
    input.name = def.name;
    if (def.placeholder) input.placeholder = def.placeholder;
    if (NO_SPELLCHECK.has(def.name)) input.spellcheck = false;

    if (def.button) {
      const row = document.createElement("div");
      row.className = "inline";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary small";
      button.dataset.action = def.button.action;
      button.textContent = def.button.label;
      row.append(input, button);
      label.append(row);
    } else {
      label.append(input);
    }
    (def.more ? moreGrid : main).append(label);
  }

  more.append(moreGrid);
  root.append(main, more);
  field(root, "type").addEventListener("change", () => updateLabels(root));
  updateLabels(root);
}

const field = (root, name) => root.querySelector(`[name="${name}"]`);

// Relabels the journal and publisher fields for the selected type.
function updateLabels(root) {
  const type = field(root, "type").value;
  root.querySelector('[data-for="container"]').textContent = CONTAINER_LABELS[type] || "Journal";
  root.querySelector('[data-for="publisher"]').textContent = PUBLISHER_LABELS[type] || "Publisher";
}

function fieldValue(c, name) {
  if (name === "authors") return authorsToText(c.authors);
  if (name === "tags") return (c.tags || []).join(", ");
  if (name === "type") return TYPES[c.type] ? c.type : "webpage";
  return c[name] ?? "";
}

// Sets every field (or only `names`, if given) from a citation.
function fillFields(root, c, names = FIELD_DEFS.map((d) => d.name)) {
  for (const name of names) field(root, name).value = fieldValue(c, name);
  updateLabels(root);
}

function readFields(root) {
  const c = {};
  for (const { name } of FIELD_DEFS) c[name] = field(root, name).value.trim();
  c.authors = parseAuthors(c.authors);
  c.tags = [...new Set(c.tags.split(",").map((t) => t.trim()).filter(Boolean))];
  c.date = normDate(c.date) || c.date;
  c.doi = normalizeDoi(c.doi) || c.doi;
  return c;
}
