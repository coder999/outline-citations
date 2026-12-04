import {
  citationStyles,
  DEFAULT_CITATION_STYLE,
} from "@shared/editor/lib/citationStyles";
import Logger from "~/utils/Logger";
import { fetchCitationStyle } from "~/utils/citationStyles";

// Style files load on demand; only the styles a document uses are fetched.
const styleFiles = import.meta.glob("../shared/csl/*.csl", {
  query: "?raw",
  import: "default",
});

/**
 * Loads a style's XML: bundled styles from the build, any other style from
 * the CSL repository through the server, else the default.
 *
 * @param id the CSL style id.
 * @param share the share it is read through, for signed-out readers.
 * @returns the style XML.
 */
export async function loadStyle(
  id: string,
  share?: { shareId?: string; documentId?: string },
): Promise<string> {
  const bundled = (styleId: string) => {
    const option = citationStyles.find((style) => style.id === styleId);
    return option
      ? (styleFiles[`../shared/csl/${option.file}.csl`]() as Promise<string>)
      : undefined;
  };
  try {
    return await (bundled(id) ?? fetchCitationStyle(id, share));
  } catch (err) {
    Logger.warn("Citation style unavailable", { id, err });
    return bundled(DEFAULT_CITATION_STYLE)!;
  }
}
