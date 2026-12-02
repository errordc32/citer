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
**Open library** opens the library page. It has two tabs: **Library**, with every cite-tab, and **Tracker**, for following journals and finding new papers (see below).

- **Projects** (left) group sources, e.g. one per paper or chapter. **+ New project** adds one. Rename or delete the selected project from its heading. Deleting a project moves its sources to *Unfiled* and keeps them.
- Move a source to another project with the menu at the top right of its card.
- **Tags** (left) lists the tags in the current project. Click one, or a tag on a card, to filter by it.
- **Search** covers titles, authors, journals, tags, notes and quotes.
- Each card links to the **Original** page, the **DOI** and the **PDF**, shows the BibTeX cite key, and holds your quotes (**Copy with citation** gives `“quote” (Author, Year)`), notes and abstract.
- **Edit** opens every field. **+ Add citation** adds a source by hand; paste a DOI and click **Look up**.
- The style menu switches every card between **APA 7**, **MLA 9**, **Chicago (author-date)**, **IEEE** and **BibTeX**.
- **Copy bibliography** copies the sources currently shown, sorted and formatted as a reference list. IEEE entries are numbered in the order shown.
- **Export** downloads the sources currently shown as **BibTeX** (for LaTeX/Overleaf), **RIS** (for Zotero, Mendeley and EndNote) or **CSV**. **Full backup** saves everything as JSON. Restore it with **Import…**, which skips sources that are already there.

## Importing a BibTeX file
Click **Import…** and pick a `.bib` file, or drop one anywhere on the library page. This works with exports from Zotero, Mendeley, JabRef, Google Scholar and Overleaf.

- Choose a **new project**, named after the file by default, or an **existing project**.
- Sources already in your library (same DOI, link or title) are skipped unless you untick the box. Repeats within the file are skipped too.
- **Cite keys are kept**, so `\cite{…}` in your paper keeps working. A key that's already taken by another source gets a letter added.
- LaTeX is turned into plain text: `{\"o}` → ö, `\emph{x}` → x, `--` → –, and protective braces are removed. `@string` abbreviations, `#` joins and month abbreviations (`month = aug`) all work.
- `keywords` become tags, and `note` becomes the card's notes.
- arXiv papers are recognized from `eprint` fields or Google Scholar's "arXiv preprint arXiv:…" and get their arXiv DOI and link.
- An entry with a missing brace or no title is listed in the import dialog and skipped. The rest of the file still imports.

## Finding similar papers
- **Find similar** on a card opens a side panel of related papers. In the popup, **Find similar** appears once the page is saved and opens the library with the panel showing.
- **Suggest papers** (toolbar) does the same for every source currently shown, e.g. a whole project. Papers related to several of your sources come first, marked "Related to 3 of your sources".
- Results come in two lists:
  - **Related works** from [OpenAlex](https://openalex.org): papers on the same topics, from any year.
  - **Recent research** from [Semantic Scholar](https://www.semanticscholar.org): recommended papers, mostly from the last year or two.
- Each result shows authors, year, venue and citation count, with links to the paper, its DOI, a free open-access copy when one exists, and a Google Scholar search.
- **+ Save** adds a result to the project picked under **Save to**. When the result has a DOI, its details come from the DOI registry. Its notes record which source it was found from. Results already in your library say **In library**; click that to jump to the cite-tab.
- **Scholar ↗** on any card or result searches Google Scholar for that title, so you can use Scholar's own "Related articles" and "Cited by" links. Google Scholar has no public API and blocks automated requests, so Citer links to it instead of querying it.

Lookups use the source's DOI or arXiv ID. Sources without either are matched by exact title, which works for most papers but rarely for web pages. Neither service needs an account. Without an API key, OpenAlex shares a small free daily quota per network, which is plenty for one person but can run out on a shared campus network. If a list can't load, the panel says why, and the other list still shows.

## Tracker
The **Tracker** tab has a search box at the top and, while it's empty, the newest papers from **your journals** underneath.

### Search
- The menu on the search box picks what to search: **All papers** (everything OpenAlex indexes), **All my journals** (only papers published in the journals you subscribe to), or any **one journal** you subscribe to. Citer remembers your choice.
- Type a topic, title, author or keywords to search OpenAlex's index of scholarly works. Results update as you type (or press Enter), most relevant first. Switch to **Newest** or **Most cited** with the menu.
- Paste a DOI to find that exact paper.
- **+ Save** adds a result to the project picked under **Save to**. **Similar** opens the similar-papers panel for that result. **Show more** loads the next 25.
- Clear the search box to go back to your journals.

### Journal subscriptions
Subscribe to journals and the Tracker lists their newest papers (articles, reviews, preprints and letters), newest first, with publication dates.

- **Manage journals** opens the journal picker. It opens by itself until you've subscribed to one.
  - Find a journal by name or ISSN and click **Subscribe**.
  - **Journals in your library** lists the journals your saved sources were published in, most cited first, so you can subscribe in one click.
  - **Unsubscribe** removes one.
- With two or more journals, the dropdown next to **Manage journals** shows one journal at a time, or **All journals**.
- Papers published since your last visit are marked **New**, and their count shows on the **Tracker** tab. Opening the full feed counts as a visit.
- **+ Save** adds a paper to the project picked under **Save to**, with a note saying which journal it came from. **Similar** opens the similar-papers panel. **Show more** loads the next 30.

### Entering authors
One author per line, as `Family, Given` (or `Given Family`, which Citer splits for you). Wrap organizations in braces, `{World Health Organization}`, so they're never inverted to "Organization, W. H."; most are recognized without the braces.

### Cite keys
Each source gets a BibTeX key like `vaswani2017attention`, unique across the library. It doesn't change when you edit the source, so `\cite{…}` in your paper keeps working. Change it under **More fields** if you like.

## Data and privacy
Data is stored locally in `chrome.storage.local` on this computer. Nothing is sent anywhere except lookups. DOI lookups send only the DOI to doi.org. **Find similar** and **Suggest papers** send the DOIs or titles of the sources you ask about to OpenAlex and Semantic Scholar. **Tracker** search sends what you type to OpenAlex, along with the IDs of the journals you've limited it to. The journal feed sends the IDs of the journals you subscribe to, and **Manage journals** sends your library's DOIs to OpenAlex to find which journals they appeared in. The data is deleted if you uninstall the extension, so export a **Full backup** now and then.

## Files
- `manifest.json`: extension manifest.
- `popup.html` / `popup.js` / `popup.css`: the toolbar popup.
- `library.html` / `library.js` / `library.css`: the library page and its Library tab.
- `explore.js`: the Tracker tab (search and journal subscriptions).
- `results.js`: paper result rows shared by the Tracker and the similar-papers panel.
- `extract.js`: the page reader, injected into the current tab.
- `lookup.js`: DOI registry lookup and the fallback for PDFs.
- `discover.js`: paper and journal search, journal feeds and similar papers (OpenAlex, Semantic Scholar), and Google Scholar links.
- `bibtex.js`: BibTeX/BibLaTeX import.
- `cite.js`: data model, name and date parsing, citation styles, BibTeX/RIS/CSV.
- `fields.js`: the citation form shared by the popup and the library.
- `store.js`: storage helpers.
- `common.css`: colors and controls shared by both pages.
