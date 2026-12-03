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
import { UserPreference } from "@shared/types";
import stores from "~/stores";
import { client } from "~/utils/ApiClient";
import {
  connectedCitationLibraries,
  Hook,
  PluginManager,
} from "~/utils/PluginManager";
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
/**
 * The library cited online papers are saved to: the user's choice in
 * Settings, else the connected library (Paperpile if both are).
 *
 * @returns its name, or undefined when saving is off or nothing is connected.
 */
async function saveTarget(): Promise<string | undefined> {
  const libraries = await connectedCitationLibraries();
  const choice = stores.auth.user?.getPreference(UserPreference.CitationSaveTo);
  if (choice === "off") {
    return undefined;
  }
  return (
    libraries.find((name) => name.toLowerCase() === choice) ?? libraries[0]
  );
}

/** Where a paper can be saved from the picker: the chosen library. */
const saveTargets = async (): Promise<string[]> => {
  const target = await saveTarget();
  return target ? [target] : connectedCitationLibraries();
};

/**
 * Adds one online paper to a library, so it can be cited from there.
 *
 * @param csl the online paper.
 * @param library the library's name, e.g. "Zotero".
 * @returns the library copy, or undefined if the library did not take it.
 */
async function saveToLibrary(csl: CslItem, library: string) {
  const provider = PluginManager.getHooks(Hook.CitationProvider).find(
    (p) => p.value.name === library,
  )?.value;
  try {
    const [copy] = (await provider?.save?.([csl])) ?? [];
    if (copy) {
      sourceById.set(copy.id, library);
    } else {
      toast.message(
        csl.DOI
          ? i18n.t("Not added. It may already be in {{ library }}", { library })
          : i18n.t("Not added. {{ library }} needs a DOI to save a paper", {
              library,
            }),
      );
    }
    return copy;
  } catch {
    toast.error(i18n.t("Could not save to {{ library }}", { library }));
    return undefined;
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

  private done = (picked: CiteItem[]) => {
    const items = picked.map((item) => {
      const source = item.source ?? sourceById.get(item.refId)?.toLowerCase();
      return source ? { ...item, source } : item;
    });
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
    const citationId = tr.doc.nodeAt(pos)?.attrs.id as string | undefined;
    view.dispatch(tr.scrollIntoView());
    this.close();
    if (citationId) {
      void this.saveCited(citationId, items);
    }
  };

  /**
   * Saves the online papers just cited to the user's library, then points
   * the citation at the library copies. Runs after insert, so citing never
   * waits on the library.
   *
   * @param citationId the citation node's id.
   * @param items the references it was given.
   */
  private saveCited = async (citationId: string, items: CiteItem[]) => {
    const online = items.filter((item) => item.source === "online" && item.csl);
    const library = online.length ? await saveTarget() : undefined;
    if (!library) {
      return;
    }
    const copies = await Promise.all(
      online.map((item) => saveToLibrary(item.csl!, library)),
    );
    const byRef = new Map(online.map((item, i) => [item.refId, copies[i]]));
    const count = copies.filter(Boolean).length;
    if (!count) {
      return;
    }
    const { view } = this.editor;
    view.state.doc.descendants((node, nodePos) => {
      if (node.type.name !== "citation" || node.attrs.id !== citationId) {
        return;
      }
      view.dispatch(
        view.state.tr.setNodeMarkup(nodePos, undefined, {
          ...node.attrs,
          items: (node.attrs.items as CiteItem[]).map((item) => {
            const copy = byRef.get(item.refId);
            return copy
              ? {
                  ...item,
                  refId: copy.id,
                  csl: copy,
                  source: library.toLowerCase(),
                }
              : item;
          }),
        }),
      );
      return false;
    });
    toast.success(
      i18n.t("Saved {{ count }} paper to {{ library }}", { count, library }),
    );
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
      onSave={saveToLibrary}
      onDone={this.done}
      onCancel={this.close}
    />
  );
}
