import type { Decoration } from "prosemirror-view";
import * as React from "react";

/** A CSL-JSON item (https://citeproc-js.readthedocs.io/en/latest/csl-json/markup.html). */
export type CslItem = { id: string; [key: string]: unknown };

/** One reference inside a citation node. */
export type CiteItem = {
  /** Stable key, also the pandoc citekey in markdown. */
  refId: string;
  /** Snapshot of the reference, so the document is self-contained. */
  csl?: CslItem;
  /** CSL locator term, e.g. "page". */
  label?: string;
  locator?: string;
  /** The library it was cited from, e.g. "paperpile"; picks the Word export mode. */
  source?: string;
};

/** A run of formatted text from the CSL engine. */
export type Run = {
  text: string;
  italic?: boolean;
  bold?: boolean;
  sup?: boolean;
  sub?: boolean;
  smallCaps?: boolean;
  underline?: boolean;
  link?: string;
};

export type BibliographyEntry = { id: string; first?: Run[]; runs: Run[] };

/**
 * Formatted output is attached to citation and bibliography nodes as node
 * decorations whose spec carries one of these keys. The nodes render a plain
 * fallback when no decoration is present (static HTML, server, no engine).
 */
export const CITATION_RUNS = "citationRuns";
export const BIBLIOGRAPHY_ENTRIES = "bibliographyEntries";

/**
 * Reads a value placed on a node by a decoration spec.
 *
 * @param decorations the node's decorations.
 * @param key the spec key.
 * @returns the value, if any.
 */
export function fromDecorations<T>(
  decorations: readonly Decoration[] | undefined,
  key: string
): T | undefined {
  for (const decoration of decorations ?? []) {
    if (key in decoration.spec) {
      return decoration.spec[key] as T;
    }
  }
  return undefined;
}

/**
 * Renders engine output as React elements.
 *
 * @param runs the formatted runs.
 * @returns the elements.
 */
/** A stretch of right-to-left text: from one RTL letter to the last, through spaces, digits and punctuation. */
const RTL_STRETCH =
  /([\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF](?:[\s\d\p{P}\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF])?)/u;

/**
 * Isolates right-to-left stretches (a Hebrew title, an Arabic journal) so the
 * numbers and punctuation around them keep the entry's own direction.
 */
function isolateRtl(text: string): React.ReactNode {
  const parts = text.split(RTL_STRETCH);
  return parts.length === 1
    ? text
    : parts.map((part, i) => (i % 2 ? <bdi key={i}>{part}</bdi> : part));
}

export function renderRuns(runs: Run[]) {
  return runs.map((run, i) => {
    let el: React.ReactNode = isolateRtl(run.text);
    if (run.italic) {
      el = <em>{el}</em>;
    }
    if (run.bold) {
      el = <strong>{el}</strong>;
    }
    if (run.underline) {
      el = <u>{el}</u>;
    }
    if (run.smallCaps) {
      el = <span style={{ fontVariant: "small-caps" }}>{el}</span>;
    }
    if (run.sup) {
      el = <sup>{el}</sup>;
    }
    if (run.sub) {
      el = <sub>{el}</sub>;
    }
    if (run.link) {
      el = (
        <a href={run.link} target="_blank" rel="noopener noreferrer">
          {el}
        </a>
      );
    }
    return <React.Fragment key={i}>{el}</React.Fragment>;
  });
}

/**
 * The pandoc key for a cite item.
 *
 * @param item the cite item.
 * @returns the citekey.
 */
export function citeKey(item: CiteItem): string {
  const key = item.csl?.["citation-key"];
  // Only characters the markdown rule reads as part of a key, so a crafted
  // id cannot end the citation early and start a link or other markup.
  return (typeof key === "string" && key ? key : item.refId).replace(
    /[^\w:.#$%&\-+?~/]/g,
    "_"
  );
}

/**
 * Maps each cited reference to the first one in the document that is the
 * same paper (same DOI or PMID), so a paper cited from two sources gets one
 * number and one bibliography entry.
 *
 * @param citations every citation's items, in document order.
 * @returns refId to the refId it should be formatted as.
 */
export function canonicalRefIds(citations: CiteItem[][]): Map<string, string> {
  const byPaper = new Map<string, string>();
  const canonical = new Map<string, string>();
  for (const item of citations.flat()) {
    if (canonical.has(item.refId)) {
      continue;
    }
    const ids = [
      item.csl?.DOI && `doi:${String(item.csl.DOI).toLowerCase()}`,
      item.csl?.PMID && `pmid:${String(item.csl.PMID)}`,
    ].filter(Boolean) as string[];
    const first = ids.map((id) => byPaper.get(id)).find(Boolean);
    canonical.set(item.refId, first ?? item.refId);
    ids.forEach((id) => byPaper.set(id, first ?? item.refId));
  }
  return canonical;
}

const NAME_FIELDS = new Set([
  "author",
  "editor",
  "translator",
  "container-author",
  "collection-editor",
  "editorial-director",
  "composer",
  "director",
  "interviewer",
  "recipient",
  "reviewed-author",
]);
const NAME_PARTS = [
  "family",
  "given",
  "literal",
  "suffix",
  "dropping-particle",
  "non-dropping-particle",
];
const DATE_FIELDS = new Set([
  "issued",
  "accessed",
  "original-date",
  "event-date",
  "submitted",
  "available-date",
]);

/** CSL locator labels, as the formatting engine accepts them. */
const LOCATOR_LABELS = new Set(
  "act appendix article-locator book canon chapter column elocation equation figure folio issue line note opus page paragraph part rule scene section sub-verbo supplement table timestamp title-locator verse volume".split(
    " "
  )
);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A CSL date with numeric date-parts, or a raw/literal string, or undefined. */
function cleanDate(value: unknown) {
  if (!isObject(value)) {
    return undefined;
  }
  const parts = Array.isArray(value["date-parts"])
    ? value["date-parts"]
        .filter(Array.isArray)
        .map((part: unknown[]) =>
          part.map((n) => Number(n)).filter((n) => Number.isFinite(n))
        )
        .filter((part) => part.length)
    : [];
  const text = ["raw", "literal"].find((k) => typeof value[k] === "string");
  return parts.length
    ? { "date-parts": parts }
    : text
      ? { [text]: value[text] as string }
      : undefined;
}

/**
 * Keeps a CSL item's fields only when they have the type CSL expects, as
 * cited data can come from imported files, pasted HTML or the API.
 *
 * @param csl the item, of unknown shape.
 * @param id the id the item must have.
 * @returns the cleaned item.
 */
export function cleanCsl(csl: unknown, id: string): CslItem {
  const out: CslItem = { id };
  if (!isObject(csl)) {
    return out;
  }
  for (const [key, value] of Object.entries(csl)) {
    if (key === "id" || key === "__proto__" || key === "constructor") {
      continue;
    }
    if (NAME_FIELDS.has(key)) {
      const names = (Array.isArray(value) ? value : [])
        .filter(isObject)
        .map((name) =>
          Object.fromEntries(
            NAME_PARTS.filter((part) => typeof name[part] === "string").map(
              (part) => [part, name[part]]
            )
          )
        )
        .filter((name) => Object.keys(name).length);
      if (names.length) {
        out[key] = names;
      }
    } else if (DATE_FIELDS.has(key)) {
      const date = cleanDate(value);
      if (date) {
        out[key] = date;
      }
    } else if (typeof value === "string" || typeof value === "number") {
      out[key] = String(value);
    }
  }
  return out;
}

/**
 * A cite item with every field of the expected type, or undefined if it has
 * no usable id.
 *
 * @param item the item, of unknown shape.
 * @returns the cleaned item.
 */
export function cleanCiteItem(item: unknown): CiteItem | undefined {
  if (!isObject(item) || typeof item.refId !== "string" || !item.refId) {
    return undefined;
  }
  const out: CiteItem = { refId: item.refId };
  if (item.csl !== undefined) {
    out.csl = cleanCsl(item.csl, item.refId);
  }
  for (const key of ["locator", "source"] as const) {
    if (typeof item[key] === "string" && item[key]) {
      out[key] = item[key] as string;
    }
  }
  // The engine rejects an unknown label, which would blank every citation.
  if (out.locator) {
    out.label = LOCATOR_LABELS.has(item.label as string)
      ? (item.label as string)
      : "page";
  }
  return out;
}

/**
 * Cleans a citation's items, dropping unusable ones.
 *
 * @param items the items, of unknown shape.
 * @returns the cleaned items; empty if none are usable.
 */
export const cleanCiteItems = (items: unknown): CiteItem[] =>
  (Array.isArray(items) ? items : [])
    .map(cleanCiteItem)
    .filter((item): item is CiteItem => !!item);
