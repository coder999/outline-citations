import { observer } from "mobx-react";
import { useCallback, useMemo } from "react";
import type { CslItem } from "@shared/editor/lib/citations";
import type { MenuItem } from "@shared/editor/types";
import SuggestionsMenu from "~/editor/components/SuggestionsMenu";
import type { Props as SuggestionsMenuProps } from "~/editor/components/SuggestionsMenu";
import SuggestionsMenuItem from "~/editor/components/SuggestionsMenuItem";
import { stubReferences } from "./stubReferences";

type CitationMenuItem = MenuItem & { title: string };

type Props = Omit<
  SuggestionsMenuProps<CitationMenuItem>,
  "renderMenuItem" | "items" | "embeds"
>;

const year = (item: CslItem) =>
  (item.issued as { "date-parts"?: number[][] } | undefined)?.[
    "date-parts"
  ]?.[0]?.[0];

const firstAuthor = (item: CslItem) =>
  (item.author as { family?: string }[] | undefined)?.[0]?.family;

/**
 * Searches references and inserts the chosen one as a citation.
 *
 * @param props the suggestion menu props.
 * @returns the menu.
 */
function CitationMenu(props: Props) {
  const search = (props.search ?? "").toLowerCase();

  const items = useMemo<CitationMenuItem[]>(
    () =>
      stubReferences
        .filter((item) =>
          [item.title, firstAuthor(item), year(item), item["citation-key"]]
            .join(" ")
            .toLowerCase()
            .includes(search)
        )
        .slice(0, 10)
        .map((csl) => ({
          name: "citation",
          title: String(csl.title),
          subtitle: [firstAuthor(csl), csl["container-title"], year(csl)]
            .filter(Boolean)
            .join(" · "),
          // The command takes structured data; MenuItem's attrs type is narrower.
          attrs: { items: [{ refId: csl.id, csl }] } as never,
        })),
    [search]
  );

  const renderMenuItem = useCallback<
    SuggestionsMenuProps<CitationMenuItem>["renderMenuItem"]
  >(
    (item, _index, options) => (
      <SuggestionsMenuItem
        {...options}
        title={item.title}
        subtitle={item.subtitle}
      />
    ),
    []
  );

  return (
    <SuggestionsMenu
      {...props}
      filterable={false}
      renderMenuItem={renderMenuItem}
      items={items}
    />
  );
}

export default observer(CitationMenu);
