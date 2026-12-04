import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { NodeSelection, TextSelection } from "prosemirror-state";
import {
  BIBLIOGRAPHY_ENTRIES,
  fromDecorations,
  renderRuns,
} from "../lib/citations";
import type { BibliographyEntry } from "../lib/citations";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import { BIBLIOGRAPHY_MARKER } from "../rules/citations";
import type { ComponentProps } from "../types";
import ReactNode from "./ReactNode";

/**
 * Where the reference list goes. Holds no content of its own: the entries
 * come from the CSL engine via a node decoration. Movable and deletable like
 * any block; the citation rule plugin parses its markdown marker.
 */
export default class Bibliography extends ReactNode {
  get name() {
    return "bibliography";
  }

  get schema(): NodeSpec {
    return {
      attrs: {},
      group: "block",
      atom: true,
      draggable: true,
      parseDOM: [{ tag: "div.bibliography" }],
      toDOM: () => ["div", { class: "bibliography" }, BIBLIOGRAPHY_MARKER],
      leafText: () => BIBLIOGRAPHY_MARKER,
    };
  }

  component = (props: Omit<ComponentProps, "theme">) => {
    const entries = fromDecorations<{
      entries: BibliographyEntry[];
      hangingIndent: boolean;
    }>(props.decorations, BIBLIOGRAPHY_ENTRIES);
    if (!entries) {
      return <div className="bibliography">{BIBLIOGRAPHY_MARKER}</div>;
    }
    return (
      <div
        className={`bibliography${props.isSelected ? " ProseMirror-selectednode" : ""}`}
        contentEditable={false}
      >
        {entries.entries.map((entry) => (
          <div
            key={entry.id}
            className={`bibliography-entry${
              entries.hangingIndent ? " hanging-indent" : ""
            }`}
          >
            {entry.first && (
              <span className="bibliography-label">
                {renderRuns(entry.first)}
              </span>
            )}
            <span>{renderRuns(entry.runs)}</span>
          </div>
        ))}
      </div>
    );
  };

  commands({ type }: { type: NodeType }) {
    return (): Command => (state, dispatch) => {
      const tr = state.tr.replaceSelectionWith(type.create());
      // Leave the cursor after the list, not on it: a selected list is
      // replaced by the next key typed.
      if (tr.selection instanceof NodeSelection) {
        const pos = tr.selection.to;
        if (!tr.doc.nodeAt(pos)?.isTextblock) {
          tr.insert(pos, state.schema.nodes.paragraph.create());
        }
        tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
      }
      dispatch?.(tr.scrollIntoView());
      return true;
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write(BIBLIOGRAPHY_MARKER);
    state.closeBlock(node);
  }

  parseMarkdown() {
    return { node: "bibliography" };
  }
}
