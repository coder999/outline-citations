import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { CheckmarkIcon, ImportIcon } from "outline-icons";
import styled from "styled-components";
import type { CiteItem, CslItem } from "@shared/editor/lib/citations";
import { s } from "@shared/styles";
import Button from "~/components/Button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "~/components/primitives/Popover";

export type PickerState = {
  open: boolean;
  /** Document position of the citation being edited, or where to insert. */
  pos: number;
  /** Whether an existing citation is being edited. */
  editing: boolean;
  /** The references already in the citation, when editing. */
  initial: CiteItem[];
  /** Screen rectangle to anchor the popover to. */
  anchor: DOMRect | null;
};

type Props = {
  state: PickerState;
  /** Searches the user's libraries (or the samples, with none connected). */
  search: (query: string) => Promise<CslItem[]>;
  /** Searches PubMed and Crossref. */
  searchOnline: (query: string) => Promise<CslItem[]>;
  /** The library a search result came from, e.g. "Zotero". */
  sourceOf: (id: string) => string | undefined;
  /** Connected libraries that online papers can be saved to. */
  saveTargets: () => Promise<string[]>;
  /** Adds an online paper to a library; returns the library copy. */
  onSave: (csl: CslItem, library: string) => Promise<CslItem | undefined>;
  onDone: (items: CiteItem[]) => void;
  onCancel: () => void;
};

/** DOI and PMID of a reference, for spotting the same paper twice. */
const paperIds = (item?: CslItem) =>
  [
    item?.DOI && `doi:${String(item.DOI).toLowerCase()}`,
    item?.PMID && `pmid:${String(item.PMID)}`,
  ].filter(Boolean) as string[];

const year = (item: CslItem) =>
  (item.issued as { "date-parts"?: number[][] } | undefined)?.[
    "date-parts"
  ]?.[0]?.[0];

const authors = (item: CslItem) => {
  const list = (item.author as { family?: string; literal?: string }[]) ?? [];
  const names = list.slice(0, 3).map((a) => a.family ?? a.literal ?? "");
  return list.length > 3 ? `${names.join(", ")} et al.` : names.join(", ");
};

/**
 * Search references and tick the ones to cite together. Ticked references
 * stay pinned at the top while searching continues; Done writes them as one
 * citation. Reopened by clicking an existing citation to change it.
 */
function CitationPicker(props: Props) {
  const { state, onCancel } = props;
  return (
    <Popover
      open={state.open}
      onOpenChange={(open) => !open && onCancel()}
      modal={false}
    >
      {state.anchor && (
        <PopoverAnchor
          virtualRef={{
            current: { getBoundingClientRect: () => state.anchor! },
          }}
        />
      )}
      <PopoverContent
        side="bottom"
        align="start"
        width={520}
        shrink
        style={{ padding: 0 }}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {/* Mounted only while open, so its state starts fresh each time. */}
        <Body {...props} />
      </PopoverContent>
    </Popover>
  );
}

function Body({
  state,
  search,
  searchOnline,
  sourceOf,
  saveTargets,
  onSave,
  onDone,
  onCancel,
}: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<CiteItem[]>(state.initial);
  const [results, setResults] = React.useState<CslItem[]>([]);
  const [online, setOnline] = React.useState<CslItem[]>([]);
  const [active, setActive] = React.useState(0);
  const [targets, setTargets] = React.useState<string[]>([]);
  /** Online papers saved to a library, by online id. */
  const [saved, setSaved] = React.useState<
    Record<string, { library: string; csl: CslItem }>
  >({});
  const [saving, setSaving] = React.useState<string | null>(null);
  /** The online paper whose library is being chosen (with two connected). */
  const [choosing, setChoosing] = React.useState<string | null>(null);

  React.useEffect(() => {
    void saveTargets().then(setTargets);
  }, [saveTargets]);

  const finish = () => onDone(selected);

  /** The save record for an online id, or for its library copy's id. */
  const savedFor = (id: string) =>
    saved[id] ?? Object.values(saved).find((entry) => entry.csl.id === id);

  const save = async (csl: CslItem, library: string) => {
    setChoosing(null);
    setSaving(csl.id);
    try {
      const copy = await onSave(csl, library);
      if (copy) {
        setSaved((prev) => ({ ...prev, [csl.id]: { library, csl: copy } }));
        // A ticked paper now cites the library copy.
        setSelected((prev) =>
          prev.map((item) =>
            item.refId === csl.id
              ? { ...item, refId: copy.id, csl: copy }
              : item,
          ),
        );
      }
    } finally {
      setSaving(null);
    }
  };

  /** The save icon, library choice, or green check for an online paper. */
  const saveControl = (csl: CslItem) => {
    const entry = savedFor(csl.id);
    if (entry) {
      return (
        <Saved title={t("Saved to {{ library }}", { library: entry.library })}>
          <CheckmarkIcon size={20} />
        </Saved>
      );
    }
    if (sourceOf(csl.id) !== "online" || !targets.length) {
      return null;
    }
    const stop = (e: React.SyntheticEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (saving === csl.id) {
      return <SaveButton as="span">{t("Saving…")}</SaveButton>;
    }
    if (choosing === csl.id) {
      return (
        <Choices onMouseDown={stop} onClick={stop}>
          {targets.map((library) => (
            <SaveButton
              key={library}
              type="button"
              onMouseDown={stop}
              onClick={(e) => {
                stop(e);
                void save(csl, library);
              }}
            >
              {library}
            </SaveButton>
          ))}
        </Choices>
      );
    }
    const label =
      targets.length === 1
        ? t("Save to {{ library }}", { library: targets[0] })
        : t("Save to my library");
    return (
      <SaveButton
        type="button"
        title={label}
        aria-label={label}
        onMouseDown={stop}
        onClick={(e) => {
          stop(e);
          if (targets.length === 1) {
            void save(csl, targets[0]);
          } else {
            setChoosing(csl.id);
          }
        }}
      >
        <ImportIcon size={20} />
      </SaveButton>
    );
  };

  React.useEffect(() => {
    let current = true;
    // Debounced: a provider search can cost several API calls.
    const timer = setTimeout(
      () => void search(query).then((found) => current && setResults(found)),
      query ? 300 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, search]);

  React.useEffect(() => {
    let current = true;
    // Slower and costs two outside services, so it waits a little longer.
    const timer = setTimeout(
      () =>
        void (
          query.trim().length < 3 ? Promise.resolve([]) : searchOnline(query)
        )
          .catch(() => [])
          .then((found) => current && setOnline(found)),
      query.trim().length < 3 ? 0 : 600,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, searchOnline]);

  const selectedIds = new Set(selected.map((item) => item.refId));
  const libraryResults = results.filter((item) => !selectedIds.has(item.id));
  // An online paper already in the library, or already ticked, is not shown.
  const known = new Set(
    [...selected.map((item) => item.csl), ...results].flatMap(paperIds),
  );
  const onlineResults = online.filter(
    (item) =>
      !selectedIds.has(item.id) &&
      !selectedIds.has(saved[item.id]?.csl.id ?? "") &&
      !paperIds(item).some((id) => known.has(id)),
  );
  const unselected = [...libraryResults, ...onlineResults];

  const toggle = (picked: CslItem) => {
    // A saved online paper is cited from its library copy.
    const csl = saved[picked.id]?.csl ?? picked;
    setSelected((prev) =>
      prev.some((item) => item.refId === csl.id)
        ? prev.filter((item) => item.refId !== csl.id)
        : [...prev, { refId: csl.id, csl }],
    );
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, unselected.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      finish();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (unselected[active]) {
        toggle(unselected[active]);
      } else {
        finish();
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  };

  const doneLabel =
    state.editing && !selected.length
      ? t("Remove citation")
      : state.editing
        ? t("Update")
        : t("Insert");

  return (
    <Wrapper onKeyDown={handleKeyDown}>
      <Search
        autoFocus
        value={query}
        placeholder={t("Search references…")}
        aria-label={t("Search references")}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
      />
      <List>
        {selected.map((item) => (
          <Row as="div" key={item.refId} $selected>
            <input
              type="checkbox"
              checked
              aria-label={t("Remove")}
              onChange={() =>
                setSelected((prev) =>
                  prev.filter((p) => p.refId !== item.refId),
                )
              }
            />
            <Reference item={item.csl} fallback={item.refId} />
            {item.csl && saveControl(item.csl)}
            <Locator
              value={item.locator ?? ""}
              placeholder={t("page")}
              aria-label={t("Page")}
              onChange={(e) => {
                const locator = e.target.value;
                setSelected((prev) =>
                  prev.map((p) =>
                    p.refId === item.refId
                      ? locator
                        ? { ...p, label: "page", locator }
                        : { refId: p.refId, csl: p.csl }
                      : p,
                  ),
                );
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  finish();
                }
              }}
            />
          </Row>
        ))}
        {selected.length > 0 && unselected.length > 0 && <Divider />}
        {unselected.map((csl, index) => (
          <React.Fragment key={csl.id}>
            {index === libraryResults.length && (
              <Section>{t("Online · PubMed and Crossref")}</Section>
            )}
            {index < libraryResults.length &&
              sourceOf(csl.id) &&
              sourceOf(csl.id) !==
                sourceOf(unselected[index - 1]?.id ?? "") && (
                <Section>{sourceOf(csl.id)}</Section>
              )}
            <Row
              $active={index === active}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(e) => {
                e.preventDefault();
                toggle(csl);
              }}
            >
              <input type="checkbox" checked={false} readOnly tabIndex={-1} />
              <Reference item={csl} fallback={csl.id} />
              <Trailing>{saveControl(csl)}</Trailing>
            </Row>
          </React.Fragment>
        ))}
        {!unselected.length && !selected.length && (
          <Empty>{t("No references found")}</Empty>
        )}
      </List>
      <Footer>
        <Hint>{t("Enter to tick · Ctrl+Enter to finish · Esc to cancel")}</Hint>
        <Button neutral onClick={onCancel}>
          {t("Cancel")}
        </Button>
        <Button onClick={finish} disabled={!state.editing && !selected.length}>
          {doneLabel}
        </Button>
      </Footer>
    </Wrapper>
  );
}

function Reference({ item, fallback }: { item?: CslItem; fallback: string }) {
  if (!item) {
    return <Text>{fallback}</Text>;
  }
  return (
    <Text>
      <Title>{String(item.title ?? fallback)}</Title>
      <Meta>
        {[authors(item), item["container-title"], year(item)]
          .filter(Boolean)
          .join(" · ")}
      </Meta>
    </Text>
  );
}

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  max-height: min(480px, var(--radix-popover-content-available-height));
`;

const Search = styled.input`
  margin: 10px 12px 6px;
  padding: 6px 8px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  background: ${s("background")};
  color: ${s("text")};
  font-size: 15px;
  outline: none;

  &:focus {
    border-color: ${s("inputBorderFocused")};
  }
`;

const List = styled.div`
  overflow-y: auto;
  padding: 4px 0;
`;

const Row = styled.label<{ $active?: boolean; $selected?: boolean }>`
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 6px 12px;
  cursor: pointer;
  background: ${(props) =>
    props.$active ? props.theme.listItemHoverBackground : "transparent"};

  input {
    margin-top: 3px;
    flex-shrink: 0;
  }
`;

const Trailing = styled.span`
  margin-left: auto;
  flex-shrink: 0;
`;

const SaveButton = styled.button`
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  padding: 2px 6px;
  border: 0;
  border-radius: 4px;
  background: none;
  color: ${s("textTertiary")};
  font-size: 12px;
  cursor: pointer;

  &:hover {
    color: ${s("text")};
    background: ${s("listItemHoverBackground")};
  }
`;

const Choices = styled.span`
  display: inline-flex;
  gap: 2px;
  flex-shrink: 0;
`;

const Saved = styled.span`
  display: inline-flex;
  flex-shrink: 0;
  color: ${(props) => props.theme.brand.green};
`;

const Locator = styled.input`
  width: 64px;
  flex-shrink: 0;
  margin-left: auto;
  padding: 2px 6px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  background: ${s("background")};
  color: ${s("text")};
  font-size: 13px;
`;

const Text = styled.span`
  display: flex;
  flex-direction: column;
  min-width: 0;
`;

const Title = styled.span`
  font-size: 14px;
  line-height: 1.35;
  color: ${s("text")};
`;

const Meta = styled.span`
  font-size: 12px;
  color: ${s("textTertiary")};
`;

const Section = styled.div`
  padding: 8px 12px 4px;
  font-size: 12px;
  font-weight: 600;
  color: ${s("textTertiary")};
`;

const Divider = styled.hr`
  margin: 4px 12px;
  border: 0;
  border-top: 1px solid ${s("divider")};
`;

const Empty = styled.div`
  padding: 8px 12px;
  color: ${s("textTertiary")};
`;

const Footer = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  border-top: 1px solid ${s("divider")};
`;

const Hint = styled.span`
  flex: 1;
  font-size: 12px;
  color: ${s("textTertiary")};
`;

export default observer(CitationPicker);
