import fetch from "@server/utils/fetch";
import type { CslItem } from "@shared/editor/lib/citations";
import type { PaperpileReference } from "../shared/toCsl";
import { paperpileToCsl } from "../shared/toCsl";

const BASE = "https://api.paperpile.com/v1";

/** Thin client for the Paperpile REST API (beta), authenticated per user. */
export class Paperpile {
  constructor(private token: string) {}

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
      headers: { Authorization: `Bearer ${this.token}` },
    });
    if (!res.ok) {
      throw new Error(`Paperpile ${res.status}`);
    }
    return (await res.json()) as T;
  }

  /**
   * Asks the REST API whether it accepts the token.
   *
   * @returns the HTTP status (200 when it works).
   */
  async probe(): Promise<number> {
    const res = await fetch(`${BASE}/references?limit=1`, {
      headers: { Authorization: `Bearer ${this.token}` },
    });
    return res.status;
  }

  /**
   * Checks the token works.
   *
   * @returns true if Paperpile accepts the token.
   */
  async verify(): Promise<boolean> {
    return (await this.probe().catch(() => 0)) === 200;
  }

  /**
   * Searches the library, or lists recent references for an empty query.
   *
   * @param query the search text.
   * @param limit the maximum number of results.
   * @returns the references as CSL-JSON.
   */
  async search(query: string, limit = 10): Promise<CslItem[]> {
    if (!query.trim()) {
      const recent = await this.get<{ data: PaperpileReference[] }>(
        `/references?limit=${limit}`
      );
      return recent.data.map(paperpileToCsl);
    }
    const found = await this.get<{ data: { referenceId?: string }[] }>(
      `/search?q=${encodeURIComponent(query)}&limit=${limit}`
    );
    // Paperpile ignores `limit` on search, so cap it here.
    const ids = found.data
      .flatMap((hit) => (hit.referenceId ? [hit.referenceId] : []))
      .slice(0, limit);
    // ponytail: one request per hit (Paperpile has no batch get); limit keeps
    // this at 11 calls per search against the 200/min per-user quota.
    const refs = await Promise.all(
      ids.map((id) =>
        this.get<{ data: PaperpileReference }>(
          `/references/${encodeURIComponent(id)}`
        ).then((res) => res.data ?? (res as unknown as PaperpileReference))
      )
    );
    return refs.map(paperpileToCsl);
  }
}
