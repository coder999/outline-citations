import { CheckmarkIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { citationStyles } from "@shared/editor/lib/citationStyles";
import { s } from "@shared/styles";
import Input from "~/components/Input";
import Text from "~/components/Text";
import type { StyleSummary } from "~/utils/citationStyles";
import { searchCitationStyles } from "~/utils/citationStyles";

type Props = {
  /** The style in use now, marked in the list. */
  current: string;
  /** Called with the chosen style id. */
  onSelect: (id: string) => void;
};

const bundled: StyleSummary[] = citationStyles.map(({ id, title }) => ({
  id,
  title,
}));

/**
 * Searches all ~10,000 styles in the CSL repository; with no search text,
 * lists the bundled ones.
 */
export default function CitationStyleDialog({ current, onSelect }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState("");
  const [found, setFound] = React.useState<StyleSummary[] | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!query.trim()) {
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      searchCitationStyles(query).then(
        (styles) => live && (setFound(styles), setFailed(false)),
        () => live && setFailed(true)
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);

  const styles = query.trim() ? (found ?? []) : bundled;

  return (
    <>
      <Input
        type="search"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("Search journals and styles…")}
        label={t("Search styles")}
        labelHidden
      />
      {failed && (
        <Text type="danger" size="small">
          {t("The style repository could not be reached.")}
        </Text>
      )}
      <List>
        {styles.map((style) => (
          <Option
            key={style.id}
            type="button"
            onClick={() => onSelect(style.id)}
            aria-current={style.id === current}
          >
            <span>
              {style.title}
              {style.titleShort && <Muted> · {style.titleShort}</Muted>}
            </span>
            {style.id === current ? (
              <CheckmarkIcon size={18} />
            ) : (
              style.format && <Muted>{style.format}</Muted>
            )}
          </Option>
        ))}
        {query.trim() && found && !styles.length && (
          <Text type="secondary">{t("No styles found")}</Text>
        )}
      </List>
    </>
  );
}

const List = styled.div`
  max-height: 50vh;
  overflow-y: auto;
  margin-top: 8px;
`;

const Option = styled.button`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 8px;
  border: 0;
  border-radius: 4px;
  background: none;
  color: ${s("text")};
  font-size: 14px;
  text-align: start;
  cursor: var(--pointer);

  &:hover,
  &:focus-visible {
    background: ${s("listItemHoverBackground")};
  }
`;

const Muted = styled.span`
  color: ${s("textTertiary")};
  font-size: 13px;
  white-space: nowrap;
`;
