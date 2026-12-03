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
   * Checks the token works.
   *
   * @returns true if Paperpile accepts the token.
   */
  async verify(): Promise<boolean> {
    try {
      await this.get("/references?limit=1");
      return true;
    } catch {
      return false;
    }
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
        `/references?limit=${limit}`,
      );
      return recent.data.map(paperpileToCsl);
    }
    const found = await this.get<{ data: { referenceId?: string }[] }>(
      `/search?q=${encodeURIComponent(query)}&limit=${limit}`,
    );
    // Paperpile ignores `limit` on search, so cap it here.
    const ids = found.data
      .flatMap((hit) => (hit.referenceId ? [hit.referenceId] : []))
      .slice(0, limit);
    // ponytail: one request per hit (Paperpile has no batch get); limit keeps
    // this at 11 calls per search against the 200/min per-user quota.
    return this.getItems(ids);
  }

  /**
   * Fetches references by id, skipping any no longer in the library.
   *
   * @param ids Paperpile reference ids.
   * @returns the references as CSL-JSON.
   */
  async getItems(ids: string[]): Promise<CslItem[]> {
    const refs = await Promise.all(
      ids.map((id) =>
        this.get<{ data: PaperpileReference }>(
          `/references/${encodeURIComponent(id)}`,
        )
          .then((res) => res.data ?? (res as unknown as PaperpileReference))
          .catch(() => undefined),
      ),
    );
    return refs.flatMap((ref) => (ref ? [paperpileToCsl(ref)] : []));
  }

  /**
   * Adds papers to the library by DOI; Paperpile fills in the metadata.
   *
   * ponytail: papers without a DOI, or already in the library ("duplicate"),
   * come back undefined and stay cited from online search.
   *
   * @param items CSL-JSON papers, e.g. from online search.
   * @returns the new library reference for each item, in the same order.
   */
  async save(items: CslItem[]): Promise<(CslItem | undefined)[]> {
    const dois = items.flatMap((item) => (item.DOI ? [String(item.DOI)] : []));
    if (!dois.length) {
      return items.map(() => undefined);
    }
    const res = await fetch(`${BASE}/references/save`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ dois }),
    });
    if (!res.ok) {
      throw new Error(`Paperpile ${res.status}`);
    }
    const body = (await res.json()) as {
      dois?: { doi: string; status: string; reference?: PaperpileReference }[];
    };
    const saved = new Map(
      (body.dois ?? []).flatMap((entry) =>
        entry.status === "created" && entry.reference
          ? [[entry.doi.toLowerCase(), paperpileToCsl(entry.reference)]]
          : [],
      ),
    );
    return items.map((item) =>
      item.DOI ? saved.get(String(item.DOI).toLowerCase()) : undefined,
    );
  }
}
