import type {
  BibliographyEntry,
  CslItem,
  Run,
} from "@shared/editor/lib/citations";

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
  clustersJson: string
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
  clusters: EngineCite[][]
): EngineOutput {
  return JSON.parse(
    render(style, locale, JSON.stringify(items), JSON.stringify(clusters))
  );
}
