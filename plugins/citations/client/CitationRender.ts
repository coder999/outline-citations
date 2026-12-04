import type { Node as ProsemirrorNode } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { Decoration, DecorationSet } from "prosemirror-view";
import Extension from "@shared/editor/lib/Extension";
import {
  BIBLIOGRAPHY_ENTRIES,
  CITATION_RUNS,
} from "@shared/editor/lib/citations";
import type { CiteItem, CslItem } from "@shared/editor/lib/citations";
import { canonicalRefIds } from "@shared/editor/lib/citations";
import Logger from "~/utils/Logger";
import { reaction } from "mobx";
import stores from "~/stores";
import { effectiveCitationStyle } from "~/utils/citationStyles";
import enUS from "../shared/csl/locales-en-US.xml?raw";
import { format, loadEngine, toEngineCites } from "./engine";
import { loadStyle } from "./loadStyle";
import type { EngineCite } from "./engine";

const key = new PluginKey<DecorationSet>("citationRender");

type Collected = {
  citations: { pos: number; node: ProsemirrorNode }[];
  bibliographies: { pos: number; node: ProsemirrorNode }[];
};

function collect(doc: ProsemirrorNode): Collected {
  const out: Collected = { citations: [], bibliographies: [] };
  doc.descendants((node, pos) => {
    if (node.type.name === "citation") {
      out.citations.push({ pos, node });
    } else if (node.type.name === "bibliography") {
      out.bibliographies.push({ pos, node });
    }
  });
  return out;
}

/**
 * Formats every citation and the bibliography with the CSL engine and hands
 * the result to the node views as node decorations. Re-renders only when the
 * cited references or their order change; other edits just map positions.
 */
export default class CitationRender extends Extension {
  get name() {
    return "citationRender";
  }

  /** Shared links, viewers and history are read-only and still need it. */
  get allowInReadOnly() {
    return true;
  }

  /** The document's chosen style, else the workspace's. */
  private get styleId(): string {
    const id = this.editor.props.id;
    return effectiveCitationStyle(
      id ? stores.documents.get(id) : undefined,
      stores.auth.team,
    );
  }

  get plugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, set) => tr.getMeta(key) ?? set.map(tr.mapping, tr.doc),
        },
        props: {
          decorations: (state) => key.getState(state),
        },
        view: (view) => {
          let lastInput = "";
          let timer: ReturnType<typeof setTimeout> | undefined;

          const run = async (target: EditorView) => {
            const { citations, bibliographies } = collect(target.state.doc);
            const styleId = this.styleId;
            const input = JSON.stringify([
              styleId,
              citations.map((c) => c.node.attrs.items),
              bibliographies.length,
            ]);
            if (input === lastInput) {
              return;
            }
            lastInput = input;
            if (!citations.length) {
              target.dispatch(
                target.state.tr.setMeta(key, DecorationSet.empty),
              );
              return;
            }

            const [render, style] = await Promise.all([
              loadEngine(),
              loadStyle(styleId, {
                shareId: this.editor.props.shareId,
                documentId: this.editor.props.id,
              }),
            ]);
            // The doc may have changed while the engine loaded.
            if (target.isDestroyed) {
              return;
            }
            const current = collect(target.state.doc);
            const items = new Map<string, CslItem>();
            const rendered: typeof current.citations = [];
            const clusters: EngineCite[][] = [];
            const canonical = canonicalRefIds(
              current.citations.map((c) => c.node.attrs.items as CiteItem[]),
            );
            for (const c of current.citations) {
              const cites = toEngineCites(
                c.node.attrs.items as CiteItem[],
                canonical,
                items,
              );
              if (!cites.length) {
                continue; // nothing to format; the node shows [@key]
              }
              rendered.push(c);
              clusters.push(cites);
            }

            let decorations: Decoration[] = [];
            if (clusters.length) {
              try {
                const out = format(
                  render,
                  style,
                  enUS,
                  [...items.values()],
                  clusters,
                );
                decorations = rendered.map((c, i) =>
                  Decoration.node(
                    c.pos,
                    c.pos + c.node.nodeSize,
                    {},
                    {
                      [CITATION_RUNS]: out.clusters[i],
                    },
                  ),
                );
                for (const b of current.bibliographies) {
                  decorations.push(
                    Decoration.node(
                      b.pos,
                      b.pos + b.node.nodeSize,
                      {},
                      {
                        [BIBLIOGRAPHY_ENTRIES]: {
                          entries: out.bibliography,
                          hangingIndent: out.hangingIndent,
                        },
                      },
                    ),
                  );
                }
              } catch (err) {
                Logger.warn("Citation formatting failed", { err });
              }
            }
            target.dispatch(
              target.state.tr.setMeta(
                key,
                DecorationSet.create(target.state.doc, decorations),
              ),
            );
          };

          const schedule = (target: EditorView) => {
            clearTimeout(timer);
            timer = setTimeout(() => void run(target), 150);
          };

          schedule(view);
          // Re-render when the document's style changes, here or elsewhere.
          const disposeStyle = reaction(
            () => this.styleId,
            () => schedule(view),
          );
          return {
            update: (target, prev) => {
              if (!prev.doc.eq(target.state.doc)) {
                schedule(target);
              }
            },
            destroy: () => {
              clearTimeout(timer);
              disposeStyle();
            },
          };
        },
      }),
    ];
  }
}
