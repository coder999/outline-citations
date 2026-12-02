import { DocumentIcon } from "outline-icons";
import { createAction } from "~/actions";
import { ActiveDocumentSection } from "~/actions/sections";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import CitationPickerExtension from "./CitationPickerExtension";
import CitationRender from "./CitationRender";

PluginManager.add([
  {
    ...config,
    type: Hook.EditorExtension,
    value: CitationRender,
  },
  {
    ...config,
    type: Hook.EditorExtension,
    value: CitationPickerExtension,
  },
  {
    ...config,
    type: Hook.ExportAction,
    value: createAction({
      name: ({ t, isMenu }) => (isMenu ? t("Word") : t("Download as Word")),
      analyticsName: "Download document as Word",
      section: ActiveDocumentSection,
      badge: ({ isMenu }) => (isMenu ? ".docx" : undefined),
      keywords: "docx word export download citations paperpile zotero",
      icon: <DocumentIcon />,
      iconInContextMenu: false,
      visible: ({ activeDocumentId, stores }) =>
        !!activeDocumentId &&
        stores.policies.abilities(activeDocumentId).download,
      perform: async ({ activeDocumentId, stores, t }) => {
        const document = activeDocumentId
          ? stores.documents.get(activeDocumentId)
          : undefined;
        if (!document) {
          return;
        }
        const { default: ExportWordDialog } =
          await import("./ExportWordDialog");
        stores.dialogs.openModal({
          title: t("Export to Word"),
          content: (
            <ExportWordDialog
              document={document}
              onDone={stores.dialogs.closeAllModals}
            />
          ),
        });
      },
    }),
  },
]);
