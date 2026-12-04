import { observable, runInAction } from "mobx";
import {
  DEFAULT_CITATION_STYLE,
  citationStyles,
} from "@shared/editor/lib/citationStyles";
import { DocumentPreference, TeamPreference } from "@shared/types";
import type Document from "~/models/Document";
import type Team from "~/models/Team";
import { client } from "~/utils/ApiClient";

/** A style from the CSL repository, as returned by `citations.styles`. */
export type StyleSummary = {
  id: string;
  title: string;
  titleShort?: string;
  format?: string;
};

/** Titles of repository styles seen this session, for menus and settings. */
const titles = observable.map<string, string>();
const fetched = new Map<string, Promise<string>>();

/**
 * The display name of a style.
 *
 * @param id the CSL style id.
 * @returns a bundled style's short name, a fetched style's title, or the id.
 */
export function citationStyleTitle(id: string): string {
  return (
    citationStyles.find((s) => s.id === id)?.title ?? titles.get(id) ?? id
  );
}

/**
 * Fetches a style that is not bundled, resolved to its independent parent.
 *
 * @param id the CSL style id.
 * @returns the style XML.
 */
export function fetchCitationStyle(
  id: string,
  share?: { shareId?: string; documentId?: string }
): Promise<string> {
  let xml = fetched.get(id);
  if (!xml) {
    xml = client.post("/citations.style", { id, ...share }).then((res) => {
      runInAction(() => titles.set(id, res.data.title));
      return res.data.xml as string;
    });
    xml.catch(() => fetched.delete(id));
    fetched.set(id, xml);
  }
  return xml;
}

/**
 * Searches every style in the CSL repository.
 *
 * @param query the search text.
 * @returns matching styles.
 */
export async function searchCitationStyles(
  query: string
): Promise<StyleSummary[]> {
  const res = await client.post("/citations.styles", { query });
  const styles = res.data as StyleSummary[];
  runInAction(() => styles.forEach((s) => titles.set(s.id, s.title)));
  return styles;
}

/**
 * The style a document renders with: its own choice, else the workspace's.
 *
 * @param document the document, if loaded.
 * @param team the current workspace.
 * @returns the CSL style id.
 */
export function effectiveCitationStyle(
  document: Document | undefined,
  team: Team | undefined
): string {
  return (
    document?.getPreference(DocumentPreference.CitationStyle) ||
    team?.getPreference(TeamPreference.CitationStyle) ||
    DEFAULT_CITATION_STYLE
  );
}
