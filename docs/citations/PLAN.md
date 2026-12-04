# Citations for Outline: build plan

Status: draft for review (2026-12-02). Upstream proposal: [outline/outline#14846](https://github.com/outline/outline/discussions/14846).
Base: fork of `outline/outline` at v1.13.0, branch `citations`.

## Goal

Write a full academic paper in Outline with:

- inline citations that group and compress (superscript ¹⁻⁵˒⁷, or `(Smith 2024; Jones 2023)`)
- a generated bibliography
- a citation style chosen per document, from any of the ~10,000 CSL styles
- references from Paperpile, Zotero, or online search (Crossref, PubMed)
- Word export with live citations that Paperpile's or Zotero's Word add-in can keep editing

The design should be mergeable upstream. If upstream declines, it should still be maintainable as a fork.

## Decisions (settled with the owner, 2026-12-02)

| Area | Decision |
| --- | --- |
| Audience | Mergeable structure: providers as plugins, per-user auth, tests |
| v1 scope | Citing, grouped superscripts, **bibliography (required)**, per-document style, Word export, Paperpile, Zotero, online search. **No footnote styles** (needs #2582). |
| Editor integration | `citation` and `bibliography` nodes in the core shared schema (like Mention); a new client-only plugin hook `EditorExtension` for the UI. Citations UI lives in `plugins/citations`; Paperpile and Zotero are providers. Revised in M0, see below. |
| Provider auth | Each user connects through the provider's sign-in (Paperpile: OAuth 2.0 PKCE; Zotero: OAuth 1.0a). Pasted API key is the fallback. |
| Reference data | Snapshot stored in the document (CSL-JSON per item). "Update from library" refreshes it. Deduplicate by DOI, then PMID. |
| Online search | Crossref and PubMed, queried server-side, no account needed. Optional "also save to my Paperpile/Zotero". |
| Collaborators without a provider | See, move and delete citations, change style, and cite from online search. Library search needs a connected account. |
| Styles | Per document, plus a workspace default. Built-in shortlist, and "search all styles" fetched on demand from the CSL repo and cached. |
| Insert UX | Type `[@`, the `/cite` block-menu item, a toolbar button, and a keyboard shortcut |
| Bibliography | Movable block, auto-inserted at the end on first citation, always regenerated, never hand-edited |
| Word export | Export dialog: Paperpile fields, Zotero fields, or plain formatted. Preselects the majority source. Formatted text is written into each field so the file reads correctly before any refresh. |
| Test environment | Separate instance `outline-dev.windomlane.org` on nexus behind the existing Access app, using a copy of data. Production upgrade (1.10 → 1.13) is separate. |
| Pacing | Milestones below, each ending in something usable on the test instance and an owner check-in. |

## Architecture

### Formatting engine: Hayagriva

- [Hayagriva](https://github.com/typst/hayagriva) (Apache-2.0, maintained by Typst) reads standard CSL styles.
- Chosen over citeproc-js, which is CPAL/AGPL. Compared on 12 real papers, AMA, JACC and APA output was identical to citeproc-js. Chicago author-date showed 3 title-case bugs, to be reported upstream.
- One WASM build, `packages/csl-wasm`, a thin `wasm-bindgen` wrapper:
  - **In:** CSL-JSON items, CSL style XML, locale XML, and an ordered list of citation clusters.
  - **Out:** rendered cluster strings plus bibliography entries, as structured runs (text, italic, bold, superscript, link) so the editor and the `.docx` writer can apply formatting.
- The same module runs in the browser (live rendering) and on the server (export, following the server-side WASM pattern in `server/models/helpers/HTMLHelper.ts`).
- CSL-JSON → Hayagriva mapping happens in the Rust wrapper. Persons stay structured (family, given, suffix, particles) because the trial showed string names get mangled.

### Editor

- **`citation` node.** Inline atom, modeled on `shared/editor/nodes/Mention.tsx`.
  - attrs: `{ id, items: [{ refId, locator?, prefix?, suffix? }] }`
  - Rendered by a React NodeView that reads output from a document-level render cache.
- **`bibliography` node.** Block atom, at most one per document, movable, no editable content.
- **Reference store.** Document-level map `refId → { csl, source: "paperpile"|"zotero"|"crossref"|"pubmed", sourceId, doi?, pmid? }`.
  - Proposed storage: a new `Document.citations` JSONB column holding references and their snapshots, so the ProseMirror JSON stays small and collaboration-safe.
  - Updates go through an API endpoint and are broadcast like other document fields.
  - Open point for maintainers: they may prefer storing this on a hidden doc-level node instead. Decide before M1 if they answer.
- **Rendering.** A ProseMirror plugin collects clusters in document order and calls the WASM engine, debounced. It writes results to a decoration-backed cache consumed by both node views. Numbering follows first appearance, as the CSL style dictates.
- **Markdown.** Pandoc syntax `[@key1; @key2, p. 4]`. A `rulePlugins` markdown-it rule is registered before `link` and must not clash with mention syntax `@[Label](mention://…)`. The bibliography serializes to a fenced marker plus rendered text, so plain-markdown readers still see references. Keys are stable citekeys (`Edelman2020-nf` style), generated when absent.
- **Insert UX.**
  - A `CitationMenu` suggestion extension (pattern: `app/editor/extensions/MentionMenu.tsx`) with trigger `[@`. It must suppress the plain `@` mention menu on the same keystroke.
  - A `/cite` entry in `app/editor/menus/block.tsx`.
  - A Cite button in the selection toolbar and the shortcut `Mod-Alt-C` (built in M2; `Mod-Shift-C` was not used).
  - Popup tabs: My library (Paperpile/Zotero, if connected) and Online (Crossref/PubMed).
  - Multi-select builds one cluster.
  - Click an existing citation to edit: reorder, remove, page locator.

### Plugin hook (upstream-friendly)

- Client `Hook.EditorExtension` in `app/utils/PluginManager.ts` (done in M0, 73983fbdf). Plugins contribute client-only extensions (menus, keymaps, decorations); the document editor waits for plugin modules before mounting.
- **Revised in M0: nodes do NOT come through a hook.** The schema is built at module load from `shared/editor/nodes` in at least four places (`server/editor/index.ts`, `app/models/helpers/ProsemirrorHelper.ts`, `shared/editor/lib/ChangesetHelper.ts`, the editors), while client plugins load asynchronously. A plugin-only node would be missing from the server schema and dropped on save. So `citation` and `bibliography` go in the core shared schema, the same way Mention is core and its providers are plugins. No server hook is needed.
- The hook is a small generic change, useful beyond citations, and can be upstreamed as its own PR.

### Providers

- `plugins/citations` owns the nodes, menu, rendering, styles and export.
- Providers implement one interface:
  - `search(query)`
  - `getItems(ids)`
  - `toCSL(item)`
  - optional `save(csl)`
- Provider plugins:
  - `plugins/paperpile`: OAuth (`/.well-known/oauth-authorization-server`, PKCE S256, dynamic client registration). Tokens are stored in `IntegrationAuthentication`, following `plugins/linear/server/api/linear.ts`. Uses REST `/v1/search`, `/v1/references`, `/v1/references/save`. Rate limit is 200/min per user; the client debounces.
  - `plugins/zotero`: OAuth 1.0a (zotero.org), or an API key. Uses the Web API v3 (`/users/{id}/items?q=`, `format=csljson`). Requires the library synced to zotero.org.
    - Built in M4 with the API key only (zotero.org/settings/keys). Zotero's CSL-JSON `id` is `libraryID/itemKey`, where libraryID is an internal number, not the user id; the provider rewrites it to `userID/itemKey`, which the Word export needs for `http://zotero.org/users/<userID>/items/<key>`. Found by the e2e on 2026-12-02.
  - Online search is server-side in `plugins/citations` (`citations.online`):
    - Crossref `api.crossref.org/works`, with the polite-pool contact read from `CITATIONS_CONTACT_EMAIL` (optional) and nothing hard-coded
    - PubMed E-utilities `esearch` plus `esummary`
    - Results are converted to CSL-JSON.
- `IntegrationService` gains `Paperpile` and `Zotero` (`shared/types/integrations.ts`).

### Styles

- **Setting.** `DocumentPreference.CitationStyle` in `shared/types/user.ts`. Same path as `headingPrefix`:
  - zod schema in `server/routes/api/documents/schema.ts`
  - `documentUpdater` merge
  - `app/models/Document.ts` get/set
  - menu action in `app/actions/definitions/documents.tsx` and `app/menus/DocumentMenu.tsx`
- **Team default.** Stored in team preferences.
- **Shortlist** (bundled `.csl`, CC BY-SA 3.0, attributed): AMA, JAMA, NEJM, JACC, Circulation, Vancouver, APA 7, Chicago author-date, Harvard, IEEE, Nature.
- **"Search all styles."** The server searches the Zotero style index (`styles-files/styles.json`, ~10,900 styles, held in memory for a day) and fetches a chosen style from `zotero.org/styles/<id>`. A dependent style is swapped for its independent parent, keeping its own title. Fetched styles are cached in Redis for 30 days, not the DB. Only the en-US locale is bundled, so a style whose default locale is another language still renders in English.

### Word export (`.docx`)

- **Built in the browser** (changed in M3): the CSL engine, the style and every reference snapshot are already client-side, so `plugins/citations/client/docx.ts` writes the OOXML and zips it with `fflate`; no server WASM. It is offered as Export → Word through a new client `Hook.ExportAction`. Single documents only; collection export can come later. Images are embedded as inline pictures (fetched with the session, fit to the page width; SVG and WebP redrawn as PNG); one that cannot load is written as `[alt]`.
- **Writer.** A small OOXML writer for paragraphs, headings, lists, emphasis, links, tables and images. No dependency unless one proves necessary; `docx` (MIT) is the fallback.
- **Citation fields.** Word complex fields (`begin` with `fldLock`, `instrText`, `separate`, result runs, `end`). Result runs carry Hayagriva's formatted text.
  - **Paperpile:** `ADDIN paperpile_citation <clusterId>…</clusterId><metadata><citation><id>…</id>…</metadata><data>base64(zlib(JSON items))</data>`.
    - Items use the add-in's schema: `pubtype: PP_ARTICLE`, `author[{first,last,initials,formatted}]`, `journal`, `journalfull`, `published{year,month,day}`, `citekey`, plus `source_id` when known.
    - Items are built from scratch. Never copy an add-in-written `_id`, `_citeMd5` or `ownerEmail`.
    - Bibliography field: `ADDIN paperpile_bibliography <pp-bibliography>…</pp-bibliography>`.
    - Style docVars go in `settings.xml`: `paperpile-styleId`, `paperpile-styleFile`, `paperpile-styleLocale`, `paperpile-doc-id`.
    - Paperpile's style ids: 12 curated styles have their own `pp-` id (`pp-apa` is APA 6th, `pp-apa7` is 7th); every other style keeps its CSL repository id, e.g. `american-medical-association`. Read 2026-12-02 from the catalog its desktop app caches (`%APPDATA%\Paperpile\csl\csl-data.json`, 11,669 styles). An unknown id makes the add-in say "could not retrieve the style"; no style at all falls back to Chicago without saying so. The mapping is `paperpileStyle()` in `docx.ts`.
    - **Verified 2026-12-02** in desktop Word, Paperpile add-in 0.10.2. A citation built from scratch rendered on refresh and on style change. Re-encoded add-in-written items rendered on style change.
  - **Zotero:** `ADDIN ZOTERO_ITEM CSL_CITATION {json}` plus `ADDIN ZOTERO_BIBL {json} CSL_BIBLIOGRAPHY`, with the documented CSL-JSON payload. Must be verified in Word with the Zotero plugin before M3 sign-off.
  - **Plain:** formatted text only.
  - **Export dialog:** Paperpile, Zotero or formatted text, preselected by where most cited references came from (each `CiteItem` records its `source`).
  - **Checks:** `docx.test.ts` unzips the output and pins the field codes for all three modes; the e2e `word.mjs` exports through the real menu and opens each file in LibreOffice (needs `libreoffice-writer-nogui`, installed on nexus 2026-12-02). Desktop Word with each add-in is Mark's sign-off.
- **Mapping risk.** Paperpile's field format is undocumented and could change. Golden-file tests pin it, and a doc-level "format version" lets the writer adapt.

## Milestones

Estimates are rough agent-hours. Each milestone ends on the test instance with an owner check-in.

| # | Delivers | Est. |
| --- | --- | --- |
| M0 | Test instance `outline-dev.windomlane.org` running the fork with copied data; WASM build pipeline for `packages/csl-wasm` (CI or remote build if local Rust is blocked); `EditorExtension` hook | 8–12 h |
| M1 | `citation` and `bibliography` nodes, reference store, live Hayagriva rendering in AMA, markdown round-trip, `[@` with a stub provider (fixture data) | 16–22 h |
| M2 | Per-document style plus team default, style shortlist and search-all, Paperpile provider (OAuth plus key fallback), `/cite`, toolbar button, shortcut, edit popover, "Update from library" | 14–20 h |
| M3 | `.docx` export: document body plus Paperpile, Zotero and plain citation modes, export dialog; verified in desktop Word with both add-ins | 12–16 h |
| M4 | Zotero provider, Crossref/PubMed online search with save-to-library, DOI/PMID dedupe, polish, upstream-ready tests, docs | 14–20 h |

**Save to library** (M4). Cited online papers are saved to one library, chosen per user on the Settings → Citations page ("Save cited online papers to"; the same page connects, re-keys and disconnects each library and shows the workspace default style, which admins change under General) (`UserPreference.CitationSaveTo`: a library name or `off`). With no choice, or a choice that isn't connected, the first connected library is used, Paperpile first. On insert, each online paper is added to that library and the citation is switched to the library copy, so Word export links it and "Update from library" covers it. Each online row in the picker also has a save icon that turns into a green check, for saving without citing. With saving off and both libraries connected, the icon asks which library.
- Paperpile: `POST /v1/references/save {dois}`; Paperpile fetches the metadata. A paper already there comes back `duplicate`, and its library copy is found by searching the bare DOI. Its search index lags new references, so a just-added duplicate can stay cited from online. Papers without a DOI are not saved.
- Zotero accepts duplicates, so the library is checked first: quick search does not cover DOIs, so it searches the title and compares DOIs. New papers go through `POST /users/{id}/items` as journalArticles (`plugins/zotero/shared/toZotero.ts`).
- i18n keys must not contain `: `, because the parser's namespace separator splits them and the last namespace overwrites `translation.json` (hit 2026-12-02).

**Word import** (after M4). Outline's .docx import (mammoth) keeps only a field's display text, so `server/converters/WordCitations.ts` swaps each EndNote, Paperpile (`ADDIN paperpile_citation`, data = base64 zlib JSON) or Zotero (`ADDIN ZOTERO_ITEM CSL_CITATION`) field for a placeholder before mammoth, and for a citation node after it. The add-in's reference list becomes one bibliography node. Paperpile items are linked to the library by `source_id`, and Zotero items by their `zotero.org/users/<id>/items/<key>` URI, so "Update from library" and Word export work on imported papers. Citations side by side, e.g. `¹²³` or `(Smith 2011)(Doshi 2026)`, become one citation, so the style compresses them (`¹⁻³`). Fields in footnotes and endnotes are read too. A note that holds only citations (what a note style such as Chicago notes writes) is removed, and its citations go where its mark was, since Outline has no notes; a note with its own text keeps it. Not read: Paperpile locators (its fields carry none that we know of) and `fldSimple` fields. A Google Docs download has no fields, only `paperpile.com/c/…` links. Paperpile's Word add-in converts those under Settings & tools → "Convert from Paperpile Google Docs" (run by hand), and then the import works. e2e: `node e2e/import.mjs <file.docx> <citations> <references>`. EndNote (`ADDIN EN.CITE`, with the full record as EndNote XML in the field code or, when long, base64 in `w:fldData`; `ADDIN EN.REFLIST` for the list) is read too. Its citations are live but unlinked (`endnote-<db-id>-<rec-number>`, no `source`), as EndNote has no public API for a provider; `<Pages>` becomes the locator. Word export has an EndNote mode too: `ADDIN EN.CITE` with each full record inline (a traveling library) and `ADDIN EN.REFLIST`; a reference imported from EndNote keeps its `db-id` and record number, so EndNote matches it to the user's record. No `EN.Layout` docVar is written, so EndNote formats with the style chosen in its ribbon. Needs a check in desktop Word with EndNote.

**"Update from library"** (moved from M2 to M4) is under Document options → Citation style. It asks each connected provider for the cited references by id (`paperpile.items`, `zotero.items`) and replaces the stored snapshots that changed. References from online search, or no longer in the library, are left as they are.

Upstream sequencing, if #14846 gets a positive answer:

1. the `EditorExtension` hook PR
2. the citations core PR
3. the provider PRs

## Testing

- **Vitest, next to code.**
  - Node and schema tests modeled on `shared/editor/nodes/Mention.test.ts`.
  - Markdown rule tests in `shared/editor/rules/`.
  - Server API and integration tests with msw mocks for Paperpile, Zotero, Crossref and PubMed.
- **Engine golden tests.** Fixed CSL-JSON fixtures × {AMA, JACC, APA, Chicago} → expected strings.
  - Fixtures are published papers only: DOIs plus synthetic library ids.
  - Must cover:
    - `1–5,7` compression
    - 20+ authors
    - particles (`van`, `de`, `von`)
    - a `Jr` suffix
    - online-first papers without pages
    - a group author
    - same-author, same-year disambiguation (`2024a/b`)
- **`.docx` golden tests.** Unzip the output and assert the field code structure. The files must open in LibreOffice headless (smoke test). Manual sign-off in desktop Word with each add-in.
- **Privacy rule (public repo).** No real library exports and no add-in-written `.docx` blobs: they embed owner name and email.

## Risks and open questions

| Risk | Mitigation |
| --- | --- |
| Upstream declines or wants a different shape | The hook-first design keeps the fork small. Re-plan after any maintainer reply. |
| Hayagriva CSL gaps (title case seen in Chicago) | Golden tests; fix upstream in Hayagriva; per-style workarounds if needed |
| Rust/WASM toolchain on nexus | Build in GitHub Actions, or offload to ryzen; commit the built `.wasm` artifact with a version |
| Paperpile API is beta, and OAuth may be gated | API-key fallback; provider interface isolates it. Checked 2026-12-02: `api.paperpile.com` offers OAuth with dynamic registration and PKCE, but its protected-resource metadata names only `mcp.paperpile.com`, and it has no refresh-token grant. Its registration endpoint answers 403 "Not authorized to use this route" to every client, so sign-in needs a client id that Paperpile issues. The flow is built and parked on branch `paperpile-oauth`; the API key is the only connection until then. |
| Paperpile Word field format undocumented | Golden tests plus a version field; re-verify on add-in updates |
| WASM size and the PWA cache | Lazy-load the engine only for documents with citations; add a `.wasm` precache rule in `vite.config.mts` |
| Collaboration correctness of the reference store | Prefer server-authoritative store with broadcast; tests with two Yjs clients |
