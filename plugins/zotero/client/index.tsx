import { LibraryIcon } from "outline-icons";
import { createLazyComponent } from "~/components/LazyLoad";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import {
  zoteroGetItems,
  zoteroSave,
  zoteroSearch,
  zoteroStatus,
} from "./zoteroSearch";

PluginManager.add([
  {
    ...config,
    type: Hook.Icon,
    value: LibraryIcon,
  },
  {
    ...config,
    type: Hook.Settings,
    value: {
      group: "Account",
      icon: LibraryIcon,
      description: "Cite references from your Zotero library.",
      component: createLazyComponent(() => import("./Settings")),
      enabled: () => true,
    },
  },
  {
    ...config,
    type: Hook.CitationProvider,
    value: {
      name: "Zotero",
      isConnected: () => zoteroStatus(),
      search: zoteroSearch,
      getItems: zoteroGetItems,
      save: zoteroSave,
    },
  },
]);
