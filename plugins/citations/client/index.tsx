import { DocumentIcon, AcademicCapIcon, RestoreIcon } from "outline-icons";
import { toast } from "sonner";
import { createAction } from "~/actions";
import { createLazyComponent } from "~/components/LazyLoad";
import { ActiveDocumentSection } from "~/actions/sections";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import CitationPickerExtension from "./CitationPickerExtension";
import CitationRender from "./CitationRender";
import { editors, updateFromLibrary } from "./updateFromLibrary";

PluginManager.add([
  {
    ...config,
    type: Hook.Settings,
    value: {
      group: "Account",
      after: "Preferences",
      icon: AcademicCapIcon,
      description:
        "Connect Paperpile or Zotero and choose where cited papers are saved.",
      component: createLazyComponent(() => import("./Settings")),
      enabled: () => true,
    },
  },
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
  {
    ...config,
    type: Hook.CitationAction,
    value: createAction({
      name: ({ t }) => t("Update from library"),
      analyticsName: "Update citations from library",
      section: ActiveDocumentSection,
      icon: <RestoreIcon />,
      visible: ({ activeDocumentId }) =>
        !!activeDocumentId && editors.has(activeDocumentId),
      perform: async ({ activeDocumentId, t }) => {
        const editor = activeDocumentId && editors.get(activeDocumentId);
        if (!editor) {
          return;
        }
        try {
          const count = await updateFromLibrary(editor);
          toast.success(
            count
              ? t("Updated {{ count }} reference", { count })
              : t("References are up to date"),
          );
        } catch {
          toast.error(t("Could not reach your reference library"));
        }
      },
    }),
  },
]);
