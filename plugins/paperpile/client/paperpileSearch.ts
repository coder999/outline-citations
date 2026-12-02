import type { CslItem } from "@shared/editor/lib/citations";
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
