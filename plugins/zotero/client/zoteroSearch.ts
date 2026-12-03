import type { CslItem } from "@shared/editor/lib/citations";
import type { JSONObject } from "@shared/types";
import { client } from "~/utils/ApiClient";

let status: Promise<boolean> | undefined;

/**
 * Whether the current user has connected Zotero. Cached for the session.
 *
 * @param refresh ask the server again.
 * @returns true if connected.
 */
export function zoteroStatus(refresh = false): Promise<boolean> {
  if (refresh || !status) {
    status = client
      .post("/zotero.status")
      .then((res) => !!res.data.connected)
      .catch(() => false);
  }
  return status;
}

/**
 * Searches the user's Zotero library.
 *
 * @param query the search text.
 * @returns matching references as CSL-JSON.
 */
export async function zoteroSearch(query: string): Promise<CslItem[]> {
  const res = await client.post("/zotero.search", { query });
  return res.data as CslItem[];
}

/**
 * Fetches references from the user's Zotero library by id.
 *
 * @param ids CSL ids of Zotero references.
 * @returns the current CSL-JSON of those still in the library.
 */
export async function zoteroGetItems(ids: string[]): Promise<CslItem[]> {
  const out: CslItem[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const res = await client.post("/zotero.items", {
      ids: ids.slice(i, i + 50),
    });
    out.push(...(res.data as CslItem[]));
  }
  return out;
}

/**
 * Adds papers (e.g. from online search) to the user's Zotero library.
 *
 * @param items CSL-JSON papers.
 * @returns the new library item for each, in order; undefined if not added.
 */
export async function zoteroSave(
  items: CslItem[],
): Promise<(CslItem | undefined)[]> {
  const res = await client.post("/zotero.save", {
    items: items as JSONObject[],
  });
  return res.data as (CslItem | undefined)[];
}

/**
 * Connects the user's Zotero library with an API key.
 *
 * @param apiKey the key.
 */
export async function zoteroConnect(apiKey: string): Promise<void> {
  await client.post("/zotero.connect", { apiKey });
  await zoteroStatus(true);
}

/** Disconnects the user's Zotero library. */
export async function zoteroDisconnect(): Promise<void> {
  await client.post("/zotero.disconnect");
  await zoteroStatus(true);
}
