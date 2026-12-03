import { BookmarkIcon } from "outline-icons";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import {
  paperpileConnect,
  paperpileDisconnect,
  paperpileGetItems,
  paperpileSave,
  paperpileSearch,
  paperpileStatus,
} from "./paperpileSearch";

PluginManager.add([
  {
    ...config,
    type: Hook.Icon,
    value: BookmarkIcon,
  },
  {
    ...config,
    type: Hook.CitationProvider,
    value: {
      name: "Paperpile",
      isConnected: paperpileStatus,
      connect: paperpileConnect,
      disconnect: paperpileDisconnect,
      search: paperpileSearch,
      getItems: paperpileGetItems,
      save: paperpileSave,
    },
  },
]);
