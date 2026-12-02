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
export function renderRuns(runs: Run[]) {
  return runs.map((run, i) => {
    let el: React.ReactNode = run.text;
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
  return typeof key === "string" && key ? key : item.refId;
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
