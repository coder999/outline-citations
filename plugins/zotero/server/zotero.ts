import type { CslItem } from "@shared/editor/lib/citations";
import fetch from "@server/utils/fetch";
import { normalizeZoteroCsl } from "../shared/normalize";

const BASE = "https://api.zotero.org";

// The user id behind each key, so a search costs one request, not two.
const userIds = new Map<string, number>();

/** Thin client for the Zotero Web API v3, authenticated by a user's API key. */
export class Zotero {
  constructor(private key: string) {}

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
      headers: { "Zotero-API-Key": this.key, "Zotero-API-Version": "3" },
    });
    if (!res.ok) {
      throw new Error(`Zotero ${res.status}`);
    }
    return (await res.json()) as T;
  }

  /**
   * The library this key belongs to.
   *
   * @returns the Zotero user id.
   */
  async userId(): Promise<number> {
    let id = userIds.get(this.key);
    if (!id) {
      ({ userID: id } = await this.get<{ userID: number }>("/keys/current"));
      userIds.set(this.key, id);
    }
    return id;
  }

  /**
   * Checks the key works and can read the library.
   *
   * @returns true if Zotero accepts the key.
   */
  async verify(): Promise<boolean> {
    try {
      const { access } = await this.get<{
        access?: { user?: { library?: boolean } };
      }>("/keys/current");
      return !!access?.user?.library;
    } catch {
      return false;
    }
  }

  /**
   * Searches the library, or lists recently changed references for an empty
   * query. Notes and attachments are skipped (top-level items only).
   *
   * @param query the search text.
   * @param limit the maximum number of results.
   * @returns the references as CSL-JSON.
   */
  async search(query: string, limit = 10): Promise<CslItem[]> {
    const params = new URLSearchParams({
      format: "csljson",
      limit: String(limit),
      itemType: "-attachment || note",
      ...(query.trim()
        ? { q: query, qmode: "titleCreatorYear" }
        : { sort: "dateModified", direction: "desc" }),
    });
    const userId = await this.userId();
    const res = await this.get<{ items: CslItem[] }>(
      `/users/${userId}/items/top?${params.toString()}`,
    );
    return res.items.map((item) => normalizeZoteroCsl(item, userId));
  }

  /**
   * Fetches references by id ("userID/itemKey"), skipping deleted ones.
   *
   * @param ids Zotero item ids from this library.
   * @returns the references as CSL-JSON.
   */
  async getItems(ids: string[]): Promise<CslItem[]> {
    const keys = ids.map((id) => id.split("/").pop()!);
    const userId = await this.userId();
    const res = await this.get<{ items: CslItem[] }>(
      `/users/${userId}/items?format=csljson&itemKey=${keys.map(encodeURIComponent).join(",")}`,
    );
    return res.items.map((item) => normalizeZoteroCsl(item, userId));
  }
}
