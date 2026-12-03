import type { CslItem } from "@shared/editor/lib/citations";

type Person = { family?: string; given?: string; literal?: string };

/**
 * Converts a CSL-JSON paper (from online search) into a new Zotero item, the
 * only format Zotero's API accepts for writes.
 *
 * ponytail: always a journalArticle, which is what PubMed and Crossref search
 * returns in practice; a book or chapter would need its own field names.
 *
 * @param item the CSL-JSON item.
 * @returns the Zotero item data to POST.
 */
export function cslToZotero(item: CslItem): Record<string, unknown> {
  const str = (value: unknown) => (value === undefined ? "" : String(value));
  const parts = (item.issued as { "date-parts"?: number[][] } | undefined)?.[
    "date-parts"
  ]?.[0];
  return {
    itemType: "journalArticle",
    title: str(item.title),
    creators: ((item.author as Person[] | undefined) ?? []).map((person) =>
      person.literal
        ? { creatorType: "author", name: person.literal }
        : {
            creatorType: "author",
            lastName: person.family ?? "",
            firstName: person.given ?? "",
          },
    ),
    publicationTitle: str(item["container-title"]),
    journalAbbreviation: str(item["container-title-short"]),
    volume: str(item.volume),
    issue: str(item.issue),
    pages: str(item.page),
    date: parts
      ? parts.map((n, i) => (i ? String(n).padStart(2, "0") : n)).join("-")
      : "",
    DOI: str(item.DOI),
    url: str(item.URL),
    extra: item.PMID ? `PMID: ${str(item.PMID)}` : "",
    tags: [],
    collections: [],
    relations: {},
  };
}
