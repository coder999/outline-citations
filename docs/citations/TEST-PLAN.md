# Citations: pre-PR test plan

Goal: try hard to break citations before the upstream PRs, in more browsers,
platforms and odd cases than the build-time tests covered. Findings go in a
table at the end, each with a fix or an explicit "won't fix" before a PR opens.

## What is already covered (2026-12-03)

| Layer | Coverage |
| --- | --- |
| Unit (Vitest) | Nodes and markdown rules; CSL engine golden tests (AMA, JACC, APA, Chicago); `.docx` field structure for Paperpile, Zotero, EndNote and plain; images; Word import of Paperpile, Zotero (inline and notes) and EndNote fields; provider APIs with mocked Paperpile, Zotero, Crossref, PubMed |
| e2e (Playwright) | Chromium on Linux only: picker, styles, settings page, save to library, update from library, import of 4 real files, Word round trip (Paperpile, EndNote) |
| Manual | Desktop Word with Paperpile and Zotero add-ins (M3, M4); the owner's work browser for M4 checks |

Gaps: Firefox, Safari/WebKit, mobile, Windows and macOS browsers, real
collaboration, large documents, hostile input, and every Outline feature that
touches a document without going through the editor (share links, history,
other exports, API).

## 1. Browsers and platforms

Run the existing e2e suites, then a manual pass of the main flows.

| Target | How |
| --- | --- |
| Chromium, Linux | existing e2e (baseline) |
| WebKit (Safari engine) | same suites with Playwright's WebKit on nexus |
| Firefox | same suites with Playwright's Firefox (needs its browser installed for Playwright) |
| Chrome and Edge, Windows | ryzen |
| Safari, macOS; Safari, iPad/iPhone | owner, by hand |
| Windows on ARM | Surface (Edge) |

Main flows for the manual pass: insert with `[@`, `/cite` and the toolbar;
edit and delete a citation; change style; bibliography; Word export in each
mode; Word import.

## 2. Editing edge cases

- Undo and redo across insert, edit, delete and style change.
- Copy and paste citations within a document, between documents, and into and
  out of another app (plain text, Google Docs, Word).
- Cut a paragraph holding citations and paste it before earlier citations:
  numbering re-orders.
- Citation inside a table cell, list item, heading, quote, notice and toggle.
- Delete the bibliography; insert two bibliographies.
- Same reference cited 50 times; 30 references in one citation.
- Duplicate the document; use it as a template; move it between collections.

## 3. Collaboration

- Two users edit the same paragraph's citations at once (two browser
  contexts): no lost citations, same numbering on both screens.
- One user changes the document's style while the other is editing.
- Offline edit, then reconnect.

## 4. Odd references

- No authors; a group author only; 100 authors; name particles; suffixes.
- No year; year only; online-first without pages; a range of pages.
- Unicode and right-to-left titles; very long titles; titles with `<`, `&`,
  quotes, markdown characters and `[@`.
- A book, a chapter, a web page and a thesis, not just journal articles.

## 5. Hostile input (security)

- Imported `.docx` whose citation data contains `<script>`, `<img onerror>`,
  `javascript:` URLs and malformed XML or JSON: nothing runs, import does not
  fail outright.
- CSL fields with HTML or very long strings via the API.
- A citation whose `refId` contains `]`, `;` or a newline, through markdown.
- Very large imported Word files and fields (10,000 citations); a corrupt
  `fldData` blob.
- Provider responses that are slow, malformed or 500.

## 6. Everything outside the editor

- Public share link and a viewer without edit rights: citations render, no
  provider calls, no errors.
- Revision history: an old version renders its citations.
- Markdown, HTML and PDF export, and the API (`documents.info`, MCP fetch).
- Search finds text near citations; the API create and update round trip
  `[@key]`.
- Dark mode, narrow (mobile) layout, keyboard-only use of the picker, screen
  reader labels.

## 7. Scale

- 300 citations and 200 references: time to first render, style switch,
  typing latency, Word export time.
- Word export with 20 large images.

## 8. Word

- Word export opened in Word for Windows, Word for Mac, LibreOffice and
  Google Docs.
- Each add-in refreshes after export: Paperpile, Zotero, EndNote.
- Imports of files written by Word for Mac and by each add-in's current
  version.

## Findings

| # | Area | What broke | Severity | Fix |
| --- | --- | --- | --- | --- |
| 1 | 5 Hostile | Word import was quadratic in the number of citations: 10,000 took about 50 s in field extraction, holding the import worker, so other users' imports timed out (502). | High | Fixed: one pass with bounded searches; the same file now takes 7 s and is then refused by Outline's size limit. Unit test: 10,000 citations under 5 s. |
| 2 | 5 Hostile | An unknown locator label (imported or pasted) made the engine throw, so every citation and the bibliography in the document showed raw `[@…]`. | Medium | Fixed: labels checked against the engine's list, both when data comes in and in the editor's formatting step (covers stored data). |
| 3 | 5 Hostile | Wrong-typed CSL fields (an author as a string, a null item) broke Paperpile and EndNote Word export with no message. | Medium | Fixed: `cleanCiteItems` on Word import, paste and export; drops fields of the wrong type. |
| 4 | 5 Hostile | Zotero items without a library link all got the id `zotero-undefined`, merging different papers into one reference. | Medium | Fixed: each gets its own id. |
| 5 | 5 Hostile | A crafted reference id could end the `[@…]` markdown early and start a link (`[@a](javascript:…)`) in markdown from the API or export. | Medium | Fixed: keys keep only characters the markdown rule reads. |
| 6 | 5 Hostile | No timeouts on Crossref, PubMed, Paperpile, Zotero or style requests; a stalled service held requests open. | Medium | Fixed: 10 s for search, 15 s for library reads, 20–30 s for styles and saves. Test: one source garbled, the other hung. |
| 7 | 5 Hostile | EndNote library ids with XML entities were kept escaped. | Low | Fixed. |
| 8 | 5 Hostile | Upstream Outline, not citations: a pasted `<a href="javascript:…">` is kept in the stored markdown. It does nothing when clicked in the editor. | Info | Not ours; to raise with Outline separately. |
| 9 | 6 Outside | Inserting a bibliography with `/bibliography` left it selected, so the next key typed deleted it. | Medium | Fixed: the cursor moves to the paragraph after it. Unit test. |
| 10 | 6 Outside | Every read-only editor, public share links included, showed raw `[@…]` and an empty bibliography: read-only editors skip extensions not marked for read-only use, and the formatter was not. | High | Fixed. e2e: a share link opened signed out formats in APA. |
| 11 | 6 Outside | Revision history showed raw `[@…]`: the history viewer did not load plugin editor extensions. | Medium | Fixed. e2e: a revision formats its citations and bibliography. |
| 12 | 6 Outside | From this branch (import keeps citation data): creating a document from HTML (MCP `create_document`, HTML format) failed, as the import task used a variable before it was defined. Dev server only. | High | Fixed. Unit test for the in-memory import. |
| 13 | 6 Outside | The picker's search box had no accessible name; a citation's number gave no hint of what it cites. | Low | Fixed: the box is labeled; a citation's tooltip lists the titles it cites. |
| 14 | 6 Outside | On a share link opened signed out, a style that is not bundled (e.g. MLA) falls back to AMA: fetching a style requires signing in. | Medium | Fixed (owner's decision): signed out, the style endpoint serves only the style of a live share's document (or its workspace). Tests: that style 200, any other 403, no share 401. e2e: MLA formats on a signed-out share. |
| 15 | 6 Outside | Markdown and HTML exports, and the static copy a share page serves, hold `[@key]`, not formatted citations: there is no server-side formatter. | Info | Known limitation; Word export is the formatted path. |
| 16 | 4 Odd references | A right-to-left journal name or title pulled the volume and pages after it into right-to-left order ("9–1 ,1" for "1, 1–9"). | Low | Fixed: right-to-left stretches are isolated (`<bdi>`); positions measured in the browser. Unit test. Word export of right-to-left text not checked in Word. |
| 17 | 2 Editing | Copying a cited sentence into another app gives the markdown keys (`[@key]`) as plain text and inside the HTML, not the formatted citation. Pasting into another Outline document is correct. | Low | Open: owner to decide. Keys suit Markdown and pandoc users; a pasted email or Word document shows them raw. |

Section 5 verified safe (2026-12-03): no script runs from any imported, pasted or exported field, in the editor or after export, in Chromium; unreadable citations keep their display text; oversized documents are refused by Outline's own limit; every Word export's XML parses. Suites: `e2e/hostile.mjs` with `hostile/gen.py`, `e2e/paste.mjs`.

Section 3 verified (2026-12-04), no findings: two windows on one document, Chromium. Simultaneous inserts, a burst of 20 inserts with typing, a delete in one window while the other cites, a style change by API while the other window inserts (both re-format to APA without a reload), and one window offline while both edit. Both windows always ended with the same citations and numbering, and the reloaded and saved document matched. Same user in two windows; a second account would exercise the same Yjs path. Suite: `e2e/collab.mjs`.

Section 6 verified (2026-12-04), Chromium: share link signed out (bundled style), revision history, search, API markdown round trip of `[@key]`, dark mode, phone width, and the picker by keyboard alone (open with `[@`, pick and insert with keys). Finding 14 fixed the same day. Suite: `e2e/outside.mjs`.

Section 1 verified (2026-12-04), automated: all 11 keyless suites pass in Chromium, WebKit 27.2 (the Safari engine) and Firefox 159, on Linux. Firefox ignores scripted paste events, so there the suites paste through the real clipboard; real copy and paste of citations works in Firefox. Ignored as not ours: WebKit's warning about the `interactive-widget` viewport key, and Firefox logging Zod's guarded `eval` probe that the content security policy blocks. Chrome and Edge on Windows share Chromium's engine; they and Safari on Apple devices are in the owner's manual pass.

Section 2 verified (2026-12-04), Firefox (headless Chromium has no clipboard over plain HTTP): undo and redo; copy and paste within and between documents with the real clipboard; cut and paste renumbers; a citation in a table, list, heading, quote, notice and toggle; two bibliographies and deleting one; one reference cited 50 times; 30 references in one citation (`2–31`); duplicate, template and move keep the data. Suite: `e2e/edits.mjs`. Finding 17 open.

Section 4 verified (2026-12-04): 16 odd references (no author, group author, 100 authors, particles, suffix, no year, online first, page range, Unicode, right-to-left, a 2,000-character title, markup in a title, book, chapter, web page, thesis) format in AMA and APA, run nothing, and export in all four Word modes with Unicode and right-to-left text intact. Suite: `e2e/oddrefs.mjs`.

Section 7 measured (2026-12-04), Chromium on nexus: 300 citations of 200 references open fully formatted in 2.5 s; a style switch re-formats in 0.9 s; typing costs 20 ms a key; Word export takes 1.6–2.1 s. 20 images of 1600×1200 import in 10 s and export to Word in 8.7 s (92 MB, all 20 embedded). Suite: `e2e/scale.mjs`.

Section 8, automated part (2026-12-04): every Word export mode opens in LibreOffice with citations, bibliography and right-to-left text; the 20-image file lays out 20 pages with 20 images. Word for Windows and Mac, Google Docs and the add-in refreshes are in the owner's manual pass.
