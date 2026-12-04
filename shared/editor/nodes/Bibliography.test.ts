import { TextSelection } from "prosemirror-state";
import {
  createEditorState,
  doc,
  p,
  schema,
  serializer,
} from "../../test/editor";
import Bibliography from "./Bibliography";

describe("Bibliography insert", () => {
  it("leaves the cursor after the list, so typing does not replace it", () => {
    let state = createEditorState(doc([p("Alpha."), p("")]));
    state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
    const insert = new Bibliography().commands({
      type: schema.nodes.bibliography,
    })();
    insert(state, (tr) => (state = state.apply(tr)));
    expect(state.selection).toBeInstanceOf(TextSelection);
    state = state.apply(state.tr.insertText("Next"));
    expect(serializer.serialize(state.doc).trim()).toBe(
      "Alpha.\n\n[bibliography]\n\nNext"
    );
  });
});
