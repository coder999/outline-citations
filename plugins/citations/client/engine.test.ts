import type { CslItem } from "@shared/editor/lib/citations";
import { toEngineCites } from "./engine";

describe("toEngineCites", () => {
  it("passes the engine only labels it knows, and skips unusable items", () => {
    const items = new Map<string, CslItem>();
    const cluster = toEngineCites(
      [
        { refId: "a", csl: { id: "a" }, locator: "3", label: "<script>" },
        { refId: "b", csl: { id: "b" }, locator: "4", label: "chapter" },
        { refId: 7, csl: { id: "c" } } as never,
      ],
      new Map(),
      items,
    );
    expect(cluster).toEqual([
      { id: "a", locator: "3", label: "page" },
      { id: "b", locator: "4", label: "chapter" },
    ]);
    expect([...items.keys()]).toEqual(["a", "b"]);
  });
});
