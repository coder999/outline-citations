import type { CslItem } from "@shared/editor/lib/citations";
import fetch from "@server/utils/fetch";
import env from "./env";

const CROSSREF = "https://api.crossref.org/works";
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

const DOI_RE =
  /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i;
const PMID_RE = /^(?:pmid:?\s*)?(\d{5,9})$/i;

const crossrefTypes: Record<string, string> = {
  "journal-article": "article-journal",
  "book-chapter": "chapter",
  "proceedings-article": "paper-conference",
  "posted-content": "article",
  monograph: "book",
  "edited-book": "book",
};

type CrossrefWork = {
  DOI: string;
  type?: string;
  title?: string[];
  author?: { given?: string; family?: string; name?: string }[];
  "container-title"?: string[];
  "short-container-title"?: string[];
  issued?: { "date-parts"?: number[][] };
  volume?: string;
  issue?: string;
  page?: string;
  publisher?: string;
};

const strip = (item: CslItem): CslItem =>
  JSON.parse(JSON.stringify(item)) as CslItem;

/**
 * Converts a Crossref work to CSL-JSON (Crossref's fields are nearly CSL).
 *
 * @param work a Crossref work.
 * @returns the CSL-JSON item, keyed "doi:<DOI>".
 */
export function crossrefToCsl(work: CrossrefWork): CslItem {
  return strip({
    id: `doi:${work.DOI.toLowerCase()}`,
    type: crossrefTypes[work.type ?? ""] ?? "article-journal",
    title: work.title?.[0],
    author: work.author?.map((a) =>
      a.family ? { family: a.family, given: a.given } : { literal: a.name },
    ),
    "container-title": work["container-title"]?.[0],
    "container-title-short": work["short-container-title"]?.[0],
    issued: work.issued?.["date-parts"]?.[0]?.[0]
      ? { "date-parts": work.issued["date-parts"] }
      : undefined,
    volume: work.volume,
    issue: work.issue,
    page: work.page,
    publisher: work.type === "journal-article" ? undefined : work.publisher,
    DOI: work.DOI,
  });
}

type PubmedSummary = {
  uid: string;
  title?: string;
  authors?: { name: string; authtype?: string }[];
  fulljournalname?: string;
  source?: string;
  pubdate?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  articleids?: { idtype: string; value: string }[];
};

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/**
 * Converts a PubMed summary to CSL-JSON. Names come as "Leon MB", so the
 * given name is the initials.
 *
 * @param doc a PubMed esummary record.
 * @returns the CSL-JSON item, keyed "pmid:<PMID>".
 */
export function pubmedToCsl(doc: PubmedSummary): CslItem {
  const [year, month, day] = (doc.pubdate ?? "").split(/\s+/);
  const monthIndex = MONTHS.indexOf((month ?? "").slice(0, 3).toLowerCase());
  const parts = [
    parseInt(year, 10),
    ...(monthIndex >= 0 ? [monthIndex + 1] : []),
    ...(monthIndex >= 0 && parseInt(day, 10) ? [parseInt(day, 10)] : []),
  ].filter((n) => !isNaN(n));
  const doi = doc.articleids?.find((a) => a.idtype === "doi")?.value;
  return strip({
    id: `pmid:${doc.uid}`,
    type: "article-journal",
    title: doc.title?.replace(/\.$/, ""),
    author: doc.authors
      ?.filter((a) => a.authtype !== "CollectiveName")
      .map((a) => {
        const match = a.name.match(/^(.*\S)\s+([A-Z]{1,4})$/);
        return match
          ? { family: match[1], given: match[2].split("").join(" ") }
          : { literal: a.name };
      }),
    "container-title": doc.fulljournalname,
    "container-title-short": doc.source,
    issued: parts.length ? { "date-parts": [parts] } : undefined,
    volume: doc.volume || undefined,
    issue: doc.issue || undefined,
    page: doc.pages || undefined,
    DOI: doi,
    PMID: doc.uid,
  });
}

const contact = () => env.CITATIONS_CONTACT_EMAIL;

/** A source that has not answered by now is treated as down. */
const TIMEOUT = 10000;

async function crossref(query: string, limit: number): Promise<CslItem[]> {
  const doi = query.match(DOI_RE)?.[1];
  const mailto = contact() ? `mailto=${encodeURIComponent(contact()!)}` : "";
  if (doi) {
    const res = await fetch(
      `${CROSSREF}/${encodeURIComponent(doi)}?${mailto}`,
      {
        timeout: TIMEOUT,
      },
    );
    return res.ok
      ? [
          crossrefToCsl(
            ((await res.json()) as { message: CrossrefWork }).message,
          ),
        ]
      : [];
  }
  const params = new URLSearchParams({
    "query.bibliographic": query,
    rows: String(limit),
    select:
      "DOI,type,title,author,container-title,short-container-title,issued,volume,issue,page,publisher",
  });
  const res = await fetch(`${CROSSREF}?${params.toString()}&${mailto}`, {
    timeout: TIMEOUT,
  });
  if (!res.ok) {
    throw new Error(`Crossref ${res.status}`);
  }
  const body = (await res.json()) as { message: { items: CrossrefWork[] } };
  return body.message.items.filter((w) => w.title?.[0]).map(crossrefToCsl);
}

async function pubmed(query: string, limit: number): Promise<CslItem[]> {
  const common = `tool=outline-citations${contact() ? `&email=${encodeURIComponent(contact()!)}` : ""}`;
  const pmid = query.match(PMID_RE)?.[1];
  let ids = pmid ? [pmid] : [];
  if (!pmid) {
    const search = await fetch(
      `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&retmax=${limit}&term=${encodeURIComponent(query)}&${common}`,
      { timeout: TIMEOUT },
    );
    if (!search.ok) {
      throw new Error(`PubMed ${search.status}`);
    }
    ids = ((await search.json()) as { esearchresult: { idlist: string[] } })
      .esearchresult.idlist;
  }
  if (!ids.length) {
    return [];
  }
  const summary = await fetch(
    `${EUTILS}/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}&${common}`,
    { timeout: TIMEOUT },
  );
  if (!summary.ok) {
    throw new Error(`PubMed ${summary.status}`);
  }
  const result = (
    (await summary.json()) as {
      result: Record<string, PubmedSummary> & { uids: string[] };
    }
  ).result;
  return (result.uids ?? []).map((uid) => pubmedToCsl(result[uid]));
}

/**
 * Searches Crossref and PubMed together. A DOI or PMID is looked up
 * directly. A paper found in both is listed once, as Crossref's record
 * (fuller names) with PubMed's PMID added.
 *
 * @param query search text, a DOI or a PMID.
 * @param limit the most results from each source.
 * @returns CSL-JSON items, PubMed's order first (it ranks clinical queries
 * better), then Crossref-only results.
 */
export async function searchOnline(
  query: string,
  limit = 8,
): Promise<CslItem[]> {
  if (!query.trim()) {
    return [];
  }
  const [fromPubmed, fromCrossref] = await Promise.all([
    pubmed(query, limit).catch(() => [] as CslItem[]),
    crossref(query, limit).catch(() => [] as CslItem[]),
  ]);
  const byDoi = new Map(
    fromCrossref.map((item) => [String(item.DOI).toLowerCase(), item]),
  );
  const merged = fromPubmed.map((item) => {
    const match = item.DOI
      ? byDoi.get(String(item.DOI).toLowerCase())
      : undefined;
    if (!match) {
      return item;
    }
    byDoi.delete(String(item.DOI).toLowerCase());
    return { ...match, PMID: item.PMID };
  });
  return [...merged, ...byDoi.values()];
}
