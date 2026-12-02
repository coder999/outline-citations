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
]);
