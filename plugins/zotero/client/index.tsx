import { LibraryIcon } from "outline-icons";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import {
  zoteroConnect,
  zoteroDisconnect,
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
    type: Hook.CitationProvider,
    value: {
      name: "Zotero",
      isConnected: zoteroStatus,
      connect: zoteroConnect,
      disconnect: zoteroDisconnect,
      search: zoteroSearch,
      getItems: zoteroGetItems,
      save: zoteroSave,
    },
  },
]);
