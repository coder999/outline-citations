import { observer } from "mobx-react";
import { BookmarkIcon, DocumentIcon, LibraryIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { CiteItem } from "@shared/editor/lib/citations";
import { cleanCiteItems } from "@shared/editor/lib/citations";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import { FileFormatSelector } from "~/components/Export/FileFormatSelector";
import Flex from "~/components/Flex";
import Text from "~/components/Text";
import useStores from "~/hooks/useStores";
import type Document from "~/models/Document";
import {
  citationStyleTitle,
  effectiveCitationStyle,
} from "~/utils/citationStyles";
import { download } from "~/utils/download";
import { buildDocx, CitationFieldMode } from "./docx";

/**
 * Picks the mode matching where most cited references came from.
 *
 * @param data the document's ProseMirror JSON.
 * @returns the preselected mode.
 */
function majorityMode(data: unknown): CitationFieldMode {
  const counts = new Map<string, number>();
  const walk = (node: {
    type?: string;
    attrs?: { items?: CiteItem[] };
    content?: unknown[];
  }) => {
    if (node.type === "citation") {
      for (const item of cleanCiteItems(node.attrs?.items)) {
        const from = item.refId.startsWith("endnote-")
          ? CitationFieldMode.EndNote
          : (item.source ?? "");
        counts.set(from, (counts.get(from) ?? 0) + 1);
      }
    }
    (node.content as (typeof node)[] | undefined)?.forEach(walk);
  };
  walk((data ?? {}) as Parameters<typeof walk>[0]);
  const paperpile = counts.get(CitationFieldMode.Paperpile) ?? 0;
  const zotero = counts.get(CitationFieldMode.Zotero) ?? 0;
  const endnote = counts.get(CitationFieldMode.EndNote) ?? 0;
  if (!paperpile && !zotero && !endnote) {
    return CitationFieldMode.Plain;
  }
  if (endnote > paperpile && endnote > zotero) {
    return CitationFieldMode.EndNote;
  }
  return zotero > paperpile
    ? CitationFieldMode.Zotero
    : CitationFieldMode.Paperpile;
}

type Props = {
  document: Document;
  onDone: () => void;
};

/** Chooses how citations are written, then downloads the .docx. */
function ExportWordDialog({ document, onDone }: Props) {
  const { t } = useTranslation();
  const { auth } = useStores();
  const [mode, setMode] = React.useState(() => majorityMode(document.data));
  const [busy, setBusy] = React.useState(false);

  const formats = [
    {
      value: CitationFieldMode.Paperpile,
      title: t("Paperpile citations"),
      extension: t("Paperpile's Word add-in can refresh and restyle them"),
      icon: <BookmarkIcon />,
    },
    {
      value: CitationFieldMode.Zotero,
      title: t("Zotero citations"),
      extension: t("Zotero's Word plugin can refresh and restyle them"),
      icon: <LibraryIcon />,
    },
    {
      value: CitationFieldMode.EndNote,
      title: t("EndNote citations"),
      extension: t(
        "EndNote's Cite While You Write can refresh and restyle them",
      ),
      icon: <LibraryIcon />,
    },
    {
      value: CitationFieldMode.Plain,
      title: t("Formatted text"),
      extension: t("Citations and references as plain text"),
      icon: <DocumentIcon />,
    },
  ];

  const handleExport = async () => {
    setBusy(true);
    try {
      const styleId = effectiveCitationStyle(document, auth.team);
      const bytes = await buildDocx({
        title: document.displayTitle,
        doc: document.data as Parameters<typeof buildDocx>[0]["doc"],
        styleId,
        styleTitle: citationStyleTitle(styleId),
        mode,
      });
      download(
        new Blob([bytes as Uint8Array<ArrayBuffer>], {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }),
        `${document.displayTitle}.docx`,
      );
      onDone();
    } catch (err) {
      toast.error(errToString(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Flex column gap={12}>
      <Text as="p" type="secondary">
        {t("How should citations be written into the Word document?")}
      </Text>
      <FileFormatSelector formats={formats} value={mode} onChange={setMode} />
      {mode === CitationFieldMode.Zotero && (
        <Text as="p" type="tertiary" size="small">
          {t(
            "Zotero’s Word plugin works only while the Zotero desktop app is open.",
          )}
        </Text>
      )}
      <Flex justify="flex-end">
        <Button onClick={handleExport} disabled={busy}>
          {busy ? `${t("Exporting")}…` : t("Export")}
        </Button>
      </Flex>
    </Flex>
  );
}

export default observer(ExportWordDialog);
