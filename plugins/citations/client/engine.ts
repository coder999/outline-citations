import type {
  BibliographyEntry,
  CiteItem,
  CslItem,
  Run,
} from "@shared/editor/lib/citations";
import { cleanCiteItems } from "@shared/editor/lib/citations";

export type EngineCite = { id: string; label?: string; locator?: string };

export type EngineOutput = {
  clusters: Run[][];
  bibliography: BibliographyEntry[];
  hangingIndent: boolean;
};

type Render = (
  styleXml: string,
  localeXml: string,
  itemsJson: string,
  clustersJson: string,
) => string;

let loading: Promise<Render> | undefined;

/**
 * Loads the CSL engine (Hayagriva compiled to WASM) once, on first use, so
 * documents without citations never download it.
 *
 * @returns the render function.
 */
export function loadEngine(): Promise<Render> {
  loading ??= (async () => {
    const [mod, { default: wasmUrl }] = await Promise.all([
      import("../../../packages/csl-wasm/pkg/csl_wasm.js"),
      import("../../../packages/csl-wasm/pkg/csl_wasm_bg.wasm?url"),
    ]);
    await mod.default({ module_or_path: wasmUrl });
    return mod.render;
  })();
  return loading;
}

/**
 * Formats citation clusters and the bibliography.
 *
 * @param render the engine's render function.
 * @param style the CSL style XML.
 * @param locale the CSL locale XML.
 * @param items the references, unique by id.
 * @param clusters the citation clusters in document order.
 * @returns the formatted output.
 */
export function format(
  render: Render,
  style: string,
  locale: string,
  items: CslItem[],
  clusters: EngineCite[][],
): EngineOutput {
  return JSON.parse(
    render(style, locale, JSON.stringify(items), JSON.stringify(clusters)),
  );
}

/**
 * Turns one citation's references into engine cites, merging references
 * that are the same paper, and collects their data.
 *
 * @param cites the citation's references.
 * @param canonical refId to the refId it is formatted as.
 * @param items collects the CSL data by formatted id.
 * @returns the cluster, empty if no reference has data.
 */
export function toEngineCites(
  cites: CiteItem[],
  canonical: Map<string, string>,
  items: Map<string, CslItem>,
): EngineCite[] {
  const cluster: EngineCite[] = [];
  // Stored data may come from anywhere; an engine error would blank them all.
  for (const { refId, csl, label, locator } of cleanCiteItems(cites)) {
    const id = canonical.get(refId) ?? refId;
    if (!csl || cluster.some((c) => c.id === id)) {
      continue;
    }
    if (!items.has(id)) {
      items.set(id, { ...csl, id });
    }
    cluster.push({ id, label, locator });
  }
  return cluster;
}
