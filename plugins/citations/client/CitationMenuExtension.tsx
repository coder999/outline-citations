import { action } from "mobx";
import type { WidgetProps } from "@shared/editor/lib/Extension";
import Suggestion from "~/editor/extensions/Suggestion";
import CitationMenu from "./CitationMenu";

/** Opens the citation search menu on `[@`. */
export default class CitationMenuExtension extends Suggestion {
  get defaultOptions() {
    return {
      trigger: "[@",
      allowSpaces: true,
      requireSearchTerm: false,
      enabledInCode: false,
    };
  }

  get name() {
    return "citation-menu";
  }

  widget = ({ rtl }: WidgetProps) => (
    <CitationMenu
      rtl={rtl}
      trigger={this.options.trigger}
      isActive={this.state.open}
      search={this.state.query}
      onClose={action(() => {
        this.state.open = false;
      })}
    />
  );
}
