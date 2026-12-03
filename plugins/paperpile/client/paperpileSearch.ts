import type { CslItem } from "@shared/editor/lib/citations";
import type { JSONObject } from "@shared/types";
import { client } from "~/utils/ApiClient";

let status: Promise<boolean> | undefined;

/**
 * Whether the current user has connected Paperpile. Cached for the session.
 *
 * @param refresh ask the server again.
 * @returns true if connected.
 */
export function paperpileStatus(refresh = false): Promise<boolean> {
  if (refresh || !status) {
    status = client
      .post("/paperpile.status")
      .then((res) => !!res.data.connected)
      .catch(() => false);
  }
  return status;
}

/**
 * Searches the user's Paperpile library.
 *
 * @param query the search text.
 * @returns matching references as CSL-JSON.
 */
export async function paperpileSearch(query: string): Promise<CslItem[]> {
  const res = await client.post("/paperpile.search", { query });
  return res.data as CslItem[];
}

/**
 * Fetches references from the user's Paperpile library by id.
 *
 * @param ids CSL ids of Paperpile references.
 * @returns the current CSL-JSON of those still in the library.
 */
export async function paperpileGetItems(ids: string[]): Promise<CslItem[]> {
  const out: CslItem[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const res = await client.post("/paperpile.items", {
      ids: ids.slice(i, i + 50),
    });
    out.push(...(res.data as CslItem[]));
  }
  return out;
}

/**
 * Adds papers (e.g. from online search) to the user's Paperpile library.
 *
 * @param items CSL-JSON papers.
 * @returns the new library item for each, in order; undefined if not added.
 */
export async function paperpileSave(
  items: CslItem[],
): Promise<(CslItem | undefined)[]> {
  const res = await client.post("/paperpile.save", {
    items: items as JSONObject[],
  });
  return res.data as (CslItem | undefined)[];
}

/**
 * Connects the user's Paperpile library with an API key.
 *
 * @param apiKey the key.
 */
export async function paperpileConnect(apiKey: string): Promise<void> {
  await client.post("/paperpile.connect", { apiKey });
  await paperpileStatus(true);
}

/** Disconnects the user's Paperpile library. */
export async function paperpileDisconnect(): Promise<void> {
  await client.post("/paperpile.disconnect");
  await paperpileStatus(true);
}
