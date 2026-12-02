import type { CslItem } from "@shared/editor/lib/citations";

/**
 * Makes Zotero's CSL-JSON standard: its `journalAbbreviation` is
 * `container-title-short` in CSL. Its id, "libraryID/itemKey", uses an
 * internal library number, so it becomes "userID/itemKey": the form a Word
 * export needs to link back to the library item.
 *
 * @param item an item from the Zotero API with format=csljson.
 * @param userId the Zotero user the item belongs to.
 * @returns the CSL-JSON item.
 */
export function normalizeZoteroCsl(item: CslItem, userId: number): CslItem {
  const { journalAbbreviation, ...csl } = item as CslItem & {
    journalAbbreviation?: string;
  };
  const rest: CslItem = {
    ...csl,
    id: `${userId}/${String(item.id).split("/").pop()}`,
  };
  return journalAbbreviation && !rest["container-title-short"]
    ? { ...rest, "container-title-short": journalAbbreviation }
    : rest;
}
