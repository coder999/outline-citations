import { BookmarkIcon } from "outline-icons";
import { createLazyComponent } from "~/components/LazyLoad";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import {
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
    type: Hook.Settings,
    value: {
      group: "Account",
      icon: BookmarkIcon,
      description: "Cite references from your Paperpile library.",
      component: createLazyComponent(() => import("./Settings")),
      enabled: () => true,
    },
  },
  {
    ...config,
    type: Hook.CitationProvider,
    value: {
      name: "Paperpile",
      isConnected: () => paperpileStatus(),
      search: paperpileSearch,
      getItems: paperpileGetItems,
      save: paperpileSave,
    },
  },
]);
