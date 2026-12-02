import type { CslItem } from "@shared/editor/lib/citations";

/** A reference as returned by the Paperpile REST API (fields we use). */
export type PaperpileReference = {
  id: string;
  type?: string;
  title?: string;
  citekey?: string;
  published?: string;
  journal?: string;
  journalfull?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  pmid?: string;
  pmc?: string;
  url?: string;
  publisher?: string;
  author?: { kind?: string; given?: string; family?: string; name?: string }[];
  editor?: { kind?: string; given?: string; family?: string; name?: string }[];
};

const types: Record<string, string> = {
  article: "article-journal",
  book: "book",
  chapter: "chapter",
  conference: "paper-conference",
  inproceedings: "paper-conference",
  thesis: "thesis",
  report: "report",
  web: "webpage",
  webpage: "webpage",
  preprint: "article",
  patent: "patent",
  dataset: "dataset",
  software: "software",
};

const names = (list: PaperpileReference["author"]) =>
  list?.map((person) =>
    person.kind === "person" || person.family
      ? { family: person.family ?? "", given: person.given }
      : { literal: person.name ?? person.family ?? "" },
  );

/**
 * Converts a Paperpile reference to CSL-JSON.
 *
 * @param ref the Paperpile reference.
 * @returns the CSL-JSON item, keyed by the Paperpile id.
 */
export function paperpileToCsl(ref: PaperpileReference): CslItem {
  const parts = (ref.published ?? "")
    .split("-")
    .map((n) => parseInt(n, 10))
    .filter((n) => !isNaN(n));
  const item: CslItem = {
    id: ref.id,
    type: types[ref.type ?? ""] ?? "article-journal",
    title: ref.title,
    "citation-key": ref.citekey,
    author: names(ref.author),
    editor: names(ref.editor),
    "container-title": ref.journalfull ?? ref.journal,
    "container-title-short": ref.journal,
    volume: ref.volume,
    issue: ref.issue,
    page: ref.pages,
    DOI: ref.doi,
    PMID: ref.pmid,
    PMCID: ref.pmc,
    URL: ref.url?.split("\n")[0],
    publisher: ref.publisher,
    issued: parts.length ? { "date-parts": [parts] } : undefined,
  };
  for (const key of Object.keys(item)) {
    if (item[key] === undefined) {
      delete item[key];
    }
  }
  return item;
}
