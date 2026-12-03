import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { UserPreference } from "@shared/types";
import { InputSelect } from "~/components/InputSelect";
import useCurrentUser from "~/hooks/useCurrentUser";
import { connectedCitationLibraries } from "~/utils/PluginManager";
import SettingRow from "./SettingRow";

/**
 * Which library cited online papers are saved to. Shown only when a citation
 * library is connected; with none chosen, the first connected one is used.
 */
export const CitationSaveSetting = observer(function CitationSaveSetting_() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const [libraries, setLibraries] = React.useState<string[]>([]);

  React.useEffect(() => {
    void connectedCitationLibraries().then(setLibraries);
  }, []);

  if (!libraries.length) {
    return null;
  }
  const stored = user.getPreference(UserPreference.CitationSaveTo);
  const value =
    stored === "off" || libraries.some((name) => name.toLowerCase() === stored)
      ? stored
      : libraries[0].toLowerCase();

  const handleChange = async (next: string) => {
    await user.savePreference(UserPreference.CitationSaveTo, next);
    toast.success(t("Preferences saved"));
  };

  return (
    <SettingRow
      name={UserPreference.CitationSaveTo}
      label={t("Save cited online papers to")}
      description={t(
        "Papers you cite from online search are added to this library, and the citation then points at the library copy.",
      )}
    >
      <InputSelect
        options={[
          ...libraries.map((name) => ({
            type: "item" as const,
            label: name,
            value: name.toLowerCase(),
          })),
          { type: "item" as const, label: t("Off"), value: "off" },
        ]}
        value={value}
        onChange={handleChange}
        label={t("Save cited online papers to")}
        labelHidden
      />
    </SettingRow>
  );
});
