import fetch from "@server/utils/fetch";
import Redis from "@server/storage/redis";
import { Day } from "@shared/utils/time";

const REPO = "https://www.zotero.org/styles";
const INDEX = "https://www.zotero.org/styles-files/styles.json";

/** A style from the Zotero style repository (the official CSL styles). */
export type StyleSummary = {
  id: string;
  title: string;
  titleShort?: string;
  format?: string;
};

type IndexEntry = {
  name: string;
  title: string;
  titleShort?: string;
  categories?: { format?: string };
};

let index: { at: number; styles: StyleSummary[] } | undefined;

/**
 * Loads the repository's style index (~10,000 styles, 3 MB), kept in memory
 * for a day.
 *
 * @returns every style.
 */
async function loadIndex(): Promise<StyleSummary[]> {
  if (index && Date.now() - index.at < Day.ms) {
    return index.styles;
  }
  try {
    const res = await fetch(INDEX, { timeout: 20000 });
    if (!res.ok) {
      throw new Error(`Style index ${res.status}`);
    }
    const entries = (await res.json()) as IndexEntry[];
    index = {
      at: Date.now(),
      styles: entries.map((e) => ({
        id: e.name,
        title: e.title,
        titleShort: e.titleShort,
        format: e.categories?.format,
      })),
    };
  } catch (err) {
    // A stale index beats none.
    if (!index) {
      throw err;
    }
  }
  return index.styles;
}

/**
 * Searches styles by title, short title or id. Every word must match.
 *
 * @param query the search text.
 * @param limit the most results to return.
 * @returns matching styles, shortest title first.
 */
export async function searchStyles(
  query: string,
  limit = 25,
): Promise<StyleSummary[]> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) {
    return [];
  }
  return (await loadIndex())
    .filter((s) => {
      const text = `${s.title} ${s.titleShort ?? ""} ${s.id}`.toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => a.title.length - b.title.length)
    .slice(0, limit);
}

/**
 * Pulls the parent id out of a dependent style, which only renames an
 * independent style (e.g. JACC uses AMA).
 *
 * @param xml the style XML.
 * @returns the parent style id, if this style is dependent.
 */
export function independentParent(xml: string): string | undefined {
  const link = xml.match(/<link\b[^>]*rel="independent-parent"[^>]*>/)?.[0];
  return link?.match(/zotero\.org\/styles\/([a-z0-9-]+)"/)?.[1];
}

/**
 * Pulls the title out of a style.
 *
 * @param xml the style XML.
 * @returns the title.
 */
export function styleTitle(xml: string): string | undefined {
  return xml.match(/<title>([^<]*)<\/title>/)?.[1];
}

async function download(id: string): Promise<string> {
  const res = await fetch(`${REPO}/${id}`, { timeout: 20000 });
  if (!res.ok) {
    throw new Error(`Style ${id}: ${res.status}`);
  }
  return res.text();
}

/**
 * Fetches a style ready for the engine: a dependent style is swapped for its
 * independent parent, keeping the dependent's title. Cached in Redis for 30
 * days so documents keep rendering if the repository is briefly unreachable.
 *
 * @param id the style id, e.g. "journal-of-the-american-college-of-cardiology".
 * @returns the title and the independent style XML.
 */
export async function getStyle(
  id: string,
): Promise<{ id: string; title: string; xml: string }> {
  const key = `citations:style:${id}`;
  const cached = await Redis.defaultClient.get(key);
  if (cached) {
    return JSON.parse(cached);
  }
  const own = await download(id);
  const parent = independentParent(own);
  const xml = parent ? await download(parent) : own;
  const style = { id, title: styleTitle(own) ?? id, xml };
  await Redis.defaultClient.set(key, JSON.stringify(style), "PX", 30 * Day.ms);
  return style;
}
