import type Token from "markdown-it/lib/token.mjs";
import type {
  NodeSpec,
  Node as ProsemirrorNode,
  NodeType,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { v4 as uuidv4 } from "uuid";
import {
  CITATION_RUNS,
  citeKey,
  cleanCiteItems,
  fromDecorations,
  renderRuns,
} from "../lib/citations";
import type { CiteItem, Run } from "../lib/citations";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import citationsRule, { labelAbbreviations } from "../rules/citations";
import type { ParsedCite } from "../rules/citations";
import type { ComponentProps } from "../types";
import ReactNode from "./ReactNode";

/**
 * Pandoc form of a citation cluster, e.g. `[@a; @b, p. 4]`.
 *
 * @param items the cite items.
 * @returns the markdown.
 */
export function citationMarkdown(items: CiteItem[]): string {
  const parts = items.map((item) => {
    if (!item.locator) {
      return `@${citeKey(item)}`;
    }
    const label = labelAbbreviations[item.label ?? "page"] ?? "p.";
    return `@${citeKey(item)}, ${label} ${item.locator}`;
  });
  return `[${parts.join("; ")}]`;
}

/**
 * An inline citation cluster: one or more references cited together. Stores
 * reference data only; the formatted text comes from the CSL engine via a
 * node decoration, so changing style never touches the document.
 */
export default class Citation extends ReactNode {
  get name() {
    return "citation";
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        id: { default: undefined },
        items: { default: [] },
      },
      inline: true,
      group: "inline",
      atom: true,
      marks: "",
      parseDOM: [
        {
          tag: "span.citation",
          priority: 100,
          getAttrs: (dom: HTMLElement) => {
            try {
              // Pasted HTML is untrusted: keep well-formed items only.
              const items = cleanCiteItems(JSON.parse(dom.dataset.items ?? ""));
              return items.length ? { id: dom.id || undefined, items } : false;
            } catch {
              return false;
            }
          },
        },
      ],
      toDOM: (node) => [
        "span",
        {
          class: "citation",
          id: node.attrs.id,
          "data-items": JSON.stringify(node.attrs.items),
        },
        citationMarkdown(node.attrs.items),
      ],
      leafText: (node) => citationMarkdown(node.attrs.items),
    };
  }

  get rulePlugins() {
    return [citationsRule];
  }

  component = (props: Omit<ComponentProps, "theme">) => {
    const runs = fromDecorations<Run[]>(props.decorations, CITATION_RUNS);
    return (
      <span
        className={`citation${props.isSelected ? " ProseMirror-selectednode" : ""}`}
        title={(props.node.attrs.items as CiteItem[])
          .map((item) => item.csl?.title ?? item.refId)
          .join("; ")}
      >
        {runs ? renderRuns(runs) : citationMarkdown(props.node.attrs.items)}
      </span>
    );
  };

  commands({ type }: { type: NodeType }) {
    return (attrs: { items: CiteItem[] }): Command =>
      (state, dispatch) => {
        dispatch?.(
          state.tr
            .replaceSelectionWith(
              type.create({ id: uuidv4(), items: attrs.items })
            )
            .scrollIntoView()
        );
        return true;
      };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write(citationMarkdown(node.attrs.items));
  }

  parseMarkdown() {
    return {
      node: "citation",
      getAttrs: (tok: Token) => ({
        id: uuidv4(),
        items: (tok.meta.cites as ParsedCite[]).map(
          ({ key, label, locator }): CiteItem => ({
            refId: key,
            ...(locator ? { label, locator } : {}),
          })
        ),
      }),
    };
  }
}
