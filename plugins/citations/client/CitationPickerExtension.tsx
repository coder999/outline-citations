import { action, observable } from "mobx";
import { InputRule } from "prosemirror-inputrules";
import { Plugin, TextSelection } from "prosemirror-state";
import type { EditorState } from "prosemirror-state";
import { v4 as uuidv4 } from "uuid";
import Extension from "@shared/editor/lib/Extension";
import type { CiteItem, CslItem } from "@shared/editor/lib/citations";
import { isInCode } from "@shared/editor/queries/isInCode";
import { toast } from "sonner";
import i18n from "i18next";
import { client } from "~/utils/ApiClient";
import { Hook, PluginManager } from "~/utils/PluginManager";
import CitationPicker from "./CitationPicker";
import type { PickerState } from "./CitationPicker";
import { stubReferences } from "./stubReferences";
import { editors } from "./updateFromLibrary";

/**
 * Searches every connected provider (Paperpile, ...). With none connected,
 * falls back to a few published references so the feature can be tried.
 *
 * @param query the search text.
 * @returns matching references.
 */
/** Which provider each search result came from, by reference id. */
const sourceById = new Map<string, string>();

const search = async (query: string): Promise<CslItem[]> => {
  const providers = PluginManager.getHooks(Hook.CitationProvider);
  const connected = (
    await Promise.all(
      providers.map(async (p) => ((await p.value.isConnected()) ? p : null)),
    )
  ).filter(Boolean);
  if (connected.length) {
    const results = await Promise.all(
      connected.map(async (p) => {
        const items = await p!.value.search(query).catch((): CslItem[] => []);
        items.forEach((item) => sourceById.set(item.id, p!.value.name));
        return items;
      }),
    );
    return results.flat();
  }
  const q = query.toLowerCase();
  return stubReferences.filter((item) =>
    JSON.stringify([item.title, item.author, item.issued, item["citation-key"]])
      .toLowerCase()
      .includes(q),
  );
};

/**
 * Searches PubMed and Crossref through the server.
 *
 * @param query the search text, a DOI or a PMID.
 * @returns matching papers.
 */
const searchOnline = async (query: string): Promise<CslItem[]> => {
  const res = await client.post("/citations.online", { query });
  const items = res.data as CslItem[];
  items.forEach((item) => sourceById.set(item.id, "online"));
  return items;
};

/**
 * Connected libraries that can take new papers.
 *
 * @returns their names, e.g. ["Paperpile", "Zotero"].
 */
const saveTargets = async (): Promise<string[]> =>
  (
    await Promise.all(
      PluginManager.getHooks(Hook.CitationProvider).map(async ({ value }) =>
        value.save && (await value.isConnected()) ? [value.name] : [],
      ),
    )
  ).flat();

/**
 * Saves the online papers among `items` to a library, so the citation points
 * at the library copy. Papers the library does not take stay as they were.
 *
 * @param items the picked references.
 * @param saveTo the library's name.
 * @returns the references, with saved ones replaced by their library copy.
 */
async function saveOnline(items: CiteItem[], saveTo: string) {
  const provider = PluginManager.getHooks(Hook.CitationProvider).find(
    (p) => p.value.name === saveTo,
  )?.value;
  const online = items.filter((item) => item.source === "online" && item.csl);
  if (!provider?.save || !online.length) {
    return items;
  }
  try {
    const saved = await provider.save(online.map((item) => item.csl!));
    const byRef = new Map(online.map((item, i) => [item.refId, saved[i]]));
    const count = saved.filter(Boolean).length;
    if (count) {
      toast.success(
        i18n.t("Saved {{ count }} paper to {{ library }}", {
          count,
          library: saveTo,
        }),
      );
    }
    if (count < online.length) {
      toast.message(
        i18n.t("Some papers were not added, e.g. already in {{ library }}", {
          library: saveTo,
        }),
      );
    }
    return items.map((item) => {
      const csl = byRef.get(item.refId);
      if (!csl) {
        return item;
      }
      sourceById.set(csl.id, saveTo);
      return { ...item, refId: csl.id, csl, source: saveTo.toLowerCase() };
    });
  } catch {
    toast.error(i18n.t("Could not save to {{ library }}", { library: saveTo }));
    return items;
  }
}

/**
 * Opens the citation picker on `[@`, and on clicking an existing citation.
 */
export default class CitationPickerExtension extends Extension {
  get name() {
    return "citation-picker";
  }

  state: PickerState = observable({
    open: false,
    pos: 0,
    editing: false,
    initial: [] as CiteItem[],
    anchor: null as DOMRect | null,
  });

  private open = action(
    (pos: number, editing: boolean, initial: CiteItem[]) => {
      const coords = this.editor.view.coordsAtPos(pos);
      this.state.anchor = new DOMRect(
        coords.left,
        coords.top,
        0,
        coords.bottom - coords.top,
      );
      this.state.pos = pos;
      this.state.editing = editing;
      this.state.initial = initial;
      this.state.open = true;
    },
  );

  private close = action(() => {
    this.state.open = false;
    this.editor.view.focus();
  });

  private done = async (picked: CiteItem[], saveTo?: string) => {
    let items = picked.map((item) => {
      const source = item.source ?? sourceById.get(item.refId)?.toLowerCase();
      return source ? { ...item, source } : item;
    });
    if (saveTo) {
      // The picker stays open meanwhile, so its position follows other edits.
      items = await saveOnline(items, saveTo);
    }
    const { view } = this.editor;
    const { pos, editing } = this.state;
    const type = view.state.schema.nodes.citation;
    let tr = view.state.tr;
    if (editing) {
      const node = tr.doc.nodeAt(pos);
      if (node?.type === type) {
        tr = items.length
          ? tr.setNodeMarkup(pos, undefined, { ...node.attrs, items })
          : tr.delete(pos, pos + node.nodeSize);
      }
    } else if (items.length) {
      const node = type.create({ id: uuidv4(), items });
      tr = tr.insert(pos, node);
      tr = tr.setSelection(TextSelection.create(tr.doc, pos + node.nodeSize));
    }
    view.dispatch(tr.scrollIntoView());
    this.close();
  };

  /** Opens the picker after the selection: `/cite` and the toolbar button. */
  commands() {
    return {
      cite: () => (state: EditorState) => {
        // Deferred so the block menu finishes removing "/cite" first.
        setTimeout(
          () => this.open(this.editor.view.state.selection.to, false, []),
          0,
        );
        return !!state;
      },
    };
  }

  keys() {
    return {
      "Mod-Alt-c": (state: EditorState) => {
        if (isInCode(state)) {
          return false;
        }
        this.open(state.selection.to, false, []);
        return true;
      },
    };
  }

  inputRules = () => [
    new InputRule(/\[@$/, (state, _match, start, end) => {
      if (isInCode(state) || !this.editor.view.editable) {
        return null;
      }
      // Remove the typed "[" (the "@" is never inserted) and open the picker
      // once the view has re-synced, as Suggestion does.
      setTimeout(() => this.open(start, false, []), 0);
      return state.tr.delete(start, end);
    }),
  ];

  get plugins() {
    return [
      new Plugin({
        // Lets document actions reach this editor ("Update from library").
        view: () => {
          const id = this.editor.props.id;
          if (id && !this.editor.props.readOnly) {
            editors.set(id, this.editor);
          }
          return {
            destroy: () => {
              if (id && editors.get(id) === this.editor) {
                editors.delete(id);
              }
            },
          };
        },
        // Keep the remembered position valid while others edit the document.
        appendTransaction: (transactions) => {
          if (this.state.open) {
            for (const tr of transactions) {
              this.state.pos = tr.mapping.map(this.state.pos, -1);
            }
          }
          return null;
        },
        props: {
          handleClickOn: (view, _pos, node, nodePos) => {
            if (node.type.name !== "citation" || !view.editable) {
              return false;
            }
            this.open(nodePos, true, node.attrs.items as CiteItem[]);
            return true;
          },
        },
      }),
    ];
  }

  widget = () => (
    <CitationPicker
      state={this.state}
      search={search}
      searchOnline={searchOnline}
      sourceOf={(id) => sourceById.get(id)}
      saveTargets={saveTargets}
      onDone={this.done}
      onCancel={this.close}
    />
  );
}
