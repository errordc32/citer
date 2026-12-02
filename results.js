// Paper result rows, shared by the similar-papers panel and the Tracker tab (search and journal feed).
//
// Each rendered result is kept in `resultRegistry` under its row's data-rid, so buttons
// can find it. A result may carry:
//   saveTo:     the project "+ Save" adds it to (else the select named by the nearest
//               [data-save-select] container)
//   provenance: the note saved with it, saying where it was found

const resultRegistry = new Map();
let nextResultId = 0;

// The saved citation matching a result, by DOI or title.
function inLibrary(r) {
  const doi = (r.doi || "").toLowerCase();
  return store.citations.find((c) => (doi && (c.doi || "").toLowerCase() === doi) || sameTitle(c.title, r.title));
}

// "2026-11-28" -> "Nov 28, 2026"; "2026-11" -> "Nov 2026"; "2026" -> "2026".
function formatDay(date) {
  const { y, m, d } = parseDate(date);
  if (!y) return "";
  const mon = m ? MONTHS[m - 1].slice(0, 3) : "";
  return m && d ? `${mon} ${d}, ${y}` : m ? `${mon} ${y}` : String(y);
}

const extLink = (href, text, title = "") =>
  `<a href="${esc(href)}" target="_blank" rel="noopener"${title ? ` title="${esc(title)}"` : ""}>${text}</a>`;

// opts: { showDate, extra (HTML under the meta line), isNew, similar }
function resultHtml(r, opts = {}) {
  const rid = String(nextResultId++);
  resultRegistry.set(rid, r);
  const have = inLibrary(r);
  const authors = r.authors.length > 3 ? `${r.authors.slice(0, 3).join(", ")} et al.` : r.authors.join(", ");
  const meta = [
    esc(authors),
    !opts.showDate && r.year,
    r.venue && `<i>${esc(r.venue)}</i>`,
    r.citedBy != null && `cited by ${Number(r.citedBy).toLocaleString()}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const url = safeUrl(r.url);
  const pdf = safeUrl(r.pdfUrl);
  const saveLabel = r.saveTo !== undefined ? `+ Save to ${esc(projectName(r.saveTo))}` : "+ Save";
  const title = url
    ? extLink(url, esc(r.title)).replace("<a ", '<a class="result-title" ')
    : `<span class="result-title">${esc(r.title)}</span>`;

  return `<div class="result" data-rid="${rid}">
    ${
      opts.showDate || opts.isNew
        ? `<p class="result-date">${opts.isNew ? '<span class="new-badge">New</span>' : ""}${esc(formatDay(r.date))}</p>`
        : ""
    }
    ${title}
    ${meta ? `<p class="meta">${meta}</p>` : ""}
    ${r.sharedBy > 1 ? `<p class="shared">Related to ${r.sharedBy} of your sources</p>` : ""}
    ${opts.extra || ""}
    ${r.abstract ? `<details><summary>Abstract</summary><p>${esc(r.abstract)}</p></details>` : ""}
    <div class="result-actions">
      ${
        have
          ? `<button type="button" class="secondary small" data-action="goto" data-id="${esc(have.id)}">In library</button>`
          : `<button type="button" class="small" data-action="save-result">${saveLabel}</button>`
      }
      ${r.doi ? extLink(doiUrl(r.doi), "DOI ↗") : ""}
      ${pdf ? extLink(pdf, "Free copy ↗", "Open-access version") : ""}
      ${extLink(scholarUrl(r.title), "Scholar ↗", "Search Google Scholar for this title")}
      ${opts.similar ? '<button type="button" class="link" data-action="similar-result">Similar</button>' : ""}
    </div>
  </div>`;
}

document.addEventListener("click", async (e) => {
  const btn = e.target.closest(".result [data-action]");
  if (!btn) return;
  const row = btn.closest(".result");
  const r = resultRegistry.get(row.dataset.rid);
  if (!r) return;

  switch (btn.dataset.action) {
    case "goto":
      showInLibrary(btn.dataset.id);
      break;
    case "similar-result":
      openSimilarFor(r, r.saveTo ?? explorePickedProject());
      break;
    case "save-result": {
      const selectId = row.closest("[data-save-select]")?.dataset.saveSelect;
      const project = r.saveTo ?? (selectId ? document.getElementById(selectId).value : store.settings.project);
      btn.disabled = true;
      btn.textContent = "Saving…";
      const citation = await resultToCitation(r);
      const saved = await saveCitation({ ...citation, project, tags: [], notes: r.provenance || "" });
      btn.outerHTML = `<button type="button" class="secondary small" data-action="goto" data-id="${esc(saved.id)}">In library</button>`;
      toast(`Saved to ${projectName(project)}.`);
      break;
    }
  }
});
