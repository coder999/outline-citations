import isEqual from "fast-deep-equal";
import type { CiteItem, CslItem } from "@shared/editor/lib/citations";
import type { Editor } from "~/editor";
import { Hook, PluginManager } from "~/utils/PluginManager";

/** The open editor of each document, by document id. */
export const editors = new Map<string, Editor>();

/**
 * Replaces the reference snapshots stored in a document's citations with the
 * current data from the library each was cited from (Paperpile, Zotero).
 * References cited from elsewhere, or no longer in the library, are kept.
 *
 * @param editor the document's editor.
 * @returns how many references changed.
 */
export async function updateFromLibrary(editor: Editor): Promise<number> {
  const { view } = editor;
  const idsBySource = new Map<string, Set<string>>();
  view.state.doc.descendants((node) => {
    if (node.type.name === "citation") {
      for (const item of node.attrs.items as CiteItem[]) {
        if (item.source && item.csl?.id) {
          const ids = idsBySource.get(item.source) ?? new Set();
          idsBySource.set(item.source, ids.add(String(item.csl.id)));
        }
      }
    }
  });

  const fresh = new Map<string, CslItem>();
  await Promise.all(
    PluginManager.getHooks(Hook.CitationProvider).map(async ({ value }) => {
      const ids = idsBySource.get(value.name.toLowerCase());
      if (ids && value.getItems && (await value.isConnected())) {
        for (const item of await value.getItems([...ids])) {
          fresh.set(`${value.name.toLowerCase()}:${item.id}`, item);
        }
      }
    }),
  );

  // Positions are read from the current document, so edits made while the
  // libraries were being asked are kept.
  const changed = new Set<string>();
  const tr = view.state.tr;
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== "citation") {
      return;
    }
    let dirty = false;
    const items = (node.attrs.items as CiteItem[]).map((item) => {
      const csl = item.csl && fresh.get(`${item.source}:${item.csl.id}`);
      if (!csl || isEqual(csl, item.csl)) {
        return item;
      }
      dirty = true;
      changed.add(`${item.source}:${item.csl!.id}`);
      return { ...item, csl };
    });
    if (dirty) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, items });
    }
  });
  if (changed.size) {
    view.dispatch(tr);
  }
  return changed.size;
}
