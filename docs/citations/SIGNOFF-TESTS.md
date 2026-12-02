# Citations: sign-off tests for M3 and M4

These tests are the ones that need you: desktop Word with the add-ins, your own libraries, and how the feature feels to use. The automated browser tests already pass on this build (commit 408cf583d, 2026-12-02): citing, styles, Word export, Paperpile and Zotero.

Site: **https://outline-dev.windomlane.org** (sign in with Google as usual).

## How to grade

Give each test one grade:

| Grade | Meaning |
| --- | --- |
| **P**: pass | Works as described. |
| **M**: minor | Works, but something looks or feels off. Add a note. |
| **F**: fail | Wrong output, error, or lost data. Add a note and a screenshot if you can. |

**Gate rules:**

- A milestone is signed off when every **Must** test is P or M.
- Any **F** on a **Must** test blocks sign-off. I fix it and send it back to you for a retest.
- **Should** tests never block. An F there becomes a to-do item.

Reply with just the IDs and grades, e.g. `W1 P, W2 M (style list slow), W3 F`.

## M3: Word export (desktop Word)

Use the two .docx files I emailed (Paperpile fields, Zotero fields). For W8–W9, also export a fresh file from the site.

| ID | Level | Do | Pass when |
| --- | --- | --- | --- |
| W1 | Must | Open the **Paperpile** .docx in desktop Word *before* touching the add-in. | Text, headings, lists and tables read correctly. Citations show as superscript numbers and the reference list is filled in. |
| W2 | Must | Paperpile add-in → refresh/update citations. | No error. The numbers and reference list stay correct (they may re-render). |
| W3 | Must | In Paperpile, switch the style (e.g. AMA → APA), then back. | Citations and the reference list change style both ways. |
| W4 | Must | Paperpile: insert one new citation in the middle of the document. | Numbering after it shifts by one and the reference list renumbers. |
| W5 | Should | Look at the citation with the page locator (“p12”) after W2 and W3. | The page number survives. A loss is a known risk; grade F if it's gone, but it won't block. |
| W6 | Must | Open the **Zotero** .docx with the Zotero Word plugin (needs the free Zotero desktop app). Click Refresh. | No error. Citations and the bibliography stay correct. |
| W7 | Must | Zotero: Document Preferences → change style, then back. | Style changes both ways. |
| W8 | Must | On the site, cite 2–3 of the `outline-test` items from **Zotero**, add a bibliography, then Export → Word → Zotero fields. Open the file, Zotero → Refresh, then click a citation and Add/Edit Citation. | Zotero recognizes the items as being from your library: the edit dialog shows them as library items, not "embedded"/unlinked. |
| W9 | Should | Export the same document as **Plain** and open it in Word. | Reads correctly, with no field codes showing. |
| W10 | Should | Open any exported file in Word on your work PC at UCHealth. | Opens without a security or "repair" warning. |

## M4: Zotero, online search, duplicates, Update from library

| ID | Level | Do | Pass when |
| --- | --- | --- | --- |
| Z1 | Must | Settings → Zotero → paste your API key → Connect. Then type `[@` in a document and search `TAVR`. | Your Zotero `outline-test` items appear and can be cited. |
| O1 | Must | In the picker, search a topic you know (e.g. `transcatheter mitral`). Wait a moment. | An "Online · PubMed and Crossref" section appears with sensible papers you can tick and cite. |
| O2 | Must | Paste a DOI, then a PMID, into the picker search. | That exact paper is the top online result. |
| O3 | Should | Search something that is in your Paperpile library. | The paper shows once, in the library section, and not again under Online. |
| D1 | Must | Cite the same paper twice: once from the library, once from Online (or from Paperpile and Zotero). | It gets **one** number and **one** bibliography entry. |
| U1 | Must | Cite a Paperpile paper. In Paperpile, edit its title (add "TEST"). In Outline: Document options → Citation style → **Update from library**. Undo the title edit afterwards. | The toast says "Updated 1 reference" and the bibliography shows the new title. |
| U2 | Should | Run Update from library again with nothing changed. | The toast says "References are up to date". |
| X1 | Must | Use the site from a **browser at UCHealth**: cite, change style, export to Word. | Everything works there; nothing is blocked. |
| X2 | Should | General feel: write a real paragraph or two with several citations. | Fast enough, and nothing confusing. Notes welcome. |

## After sign-off

- **M3 signed off:** Word export is done. A W5 fail becomes a to-do item.
- **M4 signed off:** the remaining work is polish and tests fit for submitting upstream, plus "save an online result to my library" if you want it.
