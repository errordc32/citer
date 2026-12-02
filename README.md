# Citer
Research citation organizer

A Chrome extension that saves the sources you read while researching. Each one becomes a *cite-tab*: a card with links back to the original work, its DOI and PDF, a formatted citation, and your quotes, notes and tags. The fields fill in automatically from the page you're on.

## Install (unpacked)
1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this folder.
4. Pin **Citer** from the puzzle-piece menu so its icon stays in the toolbar.

## Save a source
- Open an article, paper, preprint, book page or web page and click the toolbar icon (or press **Alt+Shift+C**). The form fills in from the page. Check it, pick a project, and click **Save cite-tab** (or press **Enter**).
- **Select text on the page first** to save it as a quote with the source. Selecting more text later and saving again adds another quote to the same cite-tab.
- If the page has a DOI, Citer also looks it up in the DOI registry (Crossref, DataCite) and fills in anything the page left out, such as volume, issue, pages and full author names. Fields you've typed in are never overwritten.
- **Look up** next to the DOI field fills the whole form from a DOI you paste. This works for sources you don't have open.
- **Re-read page** reads the current tab again and replaces the form.
- Opening Citer on a page you've already saved shows that cite-tab. Saving updates it rather than adding a duplicate. Duplicates are matched by DOI or URL.
- **Ctrl+Enter** saves from inside any field, including multi-line ones.
- The preview shows the citation in your chosen style. **Copy citation** copies it with italics, so they survive pasting into Word or Google Docs. The second button copies the in-text citation, such as `(Smith et al., 2020)`.

### Where the data comes from
In order of trust:
1. Google Scholar citation tags (`citation_title`, `citation_author`, `citation_doi`, …). Nearly every journal, preprint server (arXiv, bioRxiv), university repository and PubMed publish these.
2. Dublin Core and PRISM tags.
3. schema.org JSON-LD (`ScholarlyArticle`, `NewsArticle`, `BlogPosting`, `Book`, …), which most news sites and blogs use.
4. Open Graph and plain meta tags, then the page title.

PDFs open in Chrome's viewer have no readable metadata. For those, Citer uses the DOI or arXiv ID in the URL, if there is one, and the DOI lookup fills in the rest.

## The library
**Open library** opens every cite-tab in a full tab.

- **Projects** (left) group sources, e.g. one per paper or chapter. **+ New project** adds one. Rename or delete the selected project from its heading. Deleting a project moves its sources to *Unfiled* and keeps them.
- Move a source to another project with the menu at the top right of its card.
- **Tags** (left) lists the tags in the current project. Click one, or a tag on a card, to filter by it.
- **Search** covers titles, authors, journals, tags, notes and quotes.
- Each card links to the **Original** page, the **DOI** and the **PDF**, shows the BibTeX cite key, and holds your quotes (**Copy with citation** gives `“quote” (Author, Year)`), notes and abstract.
- **Edit** opens every field. **+ Add citation** adds a source by hand; paste a DOI and click **Look up**.
- The style menu switches every card between **APA 7**, **MLA 9**, **Chicago (author-date)**, **IEEE** and **BibTeX**.
- **Copy bibliography** copies the sources currently shown, sorted and formatted as a reference list. IEEE entries are numbered in the order shown.
- **Export** downloads the sources currently shown as **BibTeX** (for LaTeX/Overleaf), **RIS** (for Zotero, Mendeley and EndNote) or **CSV**. **Full backup** saves everything as JSON, and **Import backup** restores it, skipping sources that are already there.

### Entering authors
One author per line, as `Family, Given` (or `Given Family`, which Citer splits for you). Wrap organizations in braces, `{World Health Organization}`, so they're never inverted to "Organization, W. H."; most are recognized without the braces.

### Cite keys
Each source gets a BibTeX key like `vaswani2017attention`, unique across the library. It doesn't change when you edit the source, so `\cite{…}` in your paper keeps working. Change it under **More fields** if you like.

## Data and privacy
Data is stored locally in `chrome.storage.local` on this computer. Nothing is sent anywhere except DOI lookups, which send only the DOI to doi.org. The data is deleted if you uninstall the extension, so export a **Full backup** now and then.

## Files
- `manifest.json`: extension manifest.
- `popup.html` / `popup.js` / `popup.css`: the toolbar popup.
- `library.html` / `library.js` / `library.css`: the library page.
- `extract.js`: the page reader, injected into the current tab.
- `lookup.js`: DOI registry lookup and the fallback for PDFs.
- `cite.js`: data model, name and date parsing, citation styles, BibTeX/RIS/CSV.
- `fields.js`: the citation form shared by the popup and the library.
- `store.js`: storage helpers.
- `common.css`: colors and controls shared by both pages.
