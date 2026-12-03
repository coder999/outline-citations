import { observer } from "mobx-react";
import { AcademicCapIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { TeamPreference } from "@shared/types";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Heading from "~/components/Heading";
import Input from "~/components/Input";
import Scene from "~/components/Scene";
import Text from "~/components/Text";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import usePolicy from "~/hooks/usePolicy";
import SettingRow from "~/scenes/Settings/components/SettingRow";
import { SettingsSection } from "~/scenes/Settings/components/SettingsSection";
import { citationStyleTitle } from "~/utils/citationStyles";
import {
  connectedCitationLibraries,
  Hook,
  PluginManager,
} from "~/utils/PluginManager";
import { settingsPath } from "~/utils/routeHelpers";
import { CitationSaveSetting } from "./CitationSaveSetting";

/** The key field and its buttons; the field shrinks to fit the column. */
const KeyRow = styled(Flex)`
  > :first-child {
    min-width: 0;
  }
`;

type Provider = ReturnType<
  typeof PluginManager.getHooks<Hook.CitationProvider>
>[number]["value"];

/** One library: whether it is connected, and its key. */
const LibraryRow = observer(function LibraryRow_({
  provider,
  onChange,
}: {
  provider: Provider;
  onChange: () => void;
}) {
  const { t } = useTranslation();
  const [connected, setConnected] = React.useState<boolean | undefined>();
  const [editing, setEditing] = React.useState(false);
  const [apiKey, setApiKey] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    void provider.isConnected(true).then(setConnected);
  }, [provider]);

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await action();
      setApiKey("");
      setEditing(false);
      setConnected(await provider.isConnected());
      onChange();
      toast.success(done);
    } catch (err) {
      toast.error(errToString(err));
    } finally {
      setBusy(false);
    }
  };

  const connect = (event: React.FormEvent) => {
    event.preventDefault();
    void run(
      () => provider.connect(apiKey.trim()),
      t("{{ library }} connected", { library: provider.name }),
    );
  };

  const description = connected ? t("Connected.") : t("Not connected.");

  return (
    <SettingRow
      name={provider.name}
      label={provider.name}
      description={description}
    >
      {connected === undefined ? null : connected && !editing ? (
        <Flex gap={8}>
          <Button neutral onClick={() => setEditing(true)}>
            {t("Update key")}
          </Button>
          <Button
            neutral
            disabled={busy}
            onClick={() =>
              void run(
                provider.disconnect,
                t("{{ library }} disconnected", { library: provider.name }),
              )
            }
          >
            {t("Disconnect")}
          </Button>
        </Flex>
      ) : (
        <form onSubmit={connect}>
          <KeyRow gap={8} align="center">
            <Input
              type="password"
              label={t("{{ library }} API key", { library: provider.name })}
              labelHidden
              placeholder={t("API key")}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              autoComplete="off"
              margin={0}
              flex
            />
            <Button type="submit" disabled={busy || apiKey.trim().length < 10}>
              {busy ? `${t("Connecting")}…` : t("Connect")}
            </Button>
            {editing && (
              <Button neutral onClick={() => setEditing(false)}>
                {t("Cancel")}
              </Button>
            )}
          </KeyRow>
        </form>
      )}
    </SettingRow>
  );
});

/**
 * The user's citation settings: connected libraries, where cited online
 * papers are saved, and the workspace's default style.
 */
function CitationSettings() {
  const { t } = useTranslation();
  const team = useCurrentTeam();
  const can = usePolicy(team);
  const providers = PluginManager.getHooks(Hook.CitationProvider).map(
    (hook) => hook.value,
  );
  const [libraries, setLibraries] = React.useState<string[]>([]);
  const refresh = React.useCallback(() => {
    void connectedCitationLibraries().then(setLibraries);
  }, []);
  React.useEffect(refresh, [refresh]);

  return (
    <Scene title={t("Citations")} icon={<AcademicCapIcon />}>
      <Heading>{t("Citations")}</Heading>

      <SettingsSection
        title={t("Libraries")}
        description={t(
          "A connected library is searched when you insert a citation, and papers you cite from online search can be saved to it. API keys are stored encrypted.",
        )}
      >
        {providers.map((provider) => (
          <LibraryRow
            key={provider.name}
            provider={provider}
            onChange={refresh}
          />
        ))}
      </SettingsSection>

      {libraries.length > 0 && (
        <SettingsSection title={t("Saving")}>
          <CitationSaveSetting libraries={libraries} />
        </SettingsSection>
      )}

      <SettingsSection title={t("Style")}>
        <SettingRow
          name="citationStyle"
          label={t("Default citation style")}
          description={t(
            "Set for the whole workspace. Each document can choose its own style from Document options.",
          )}
        >
          <Flex gap={12} align="center">
            <Text>
              {citationStyleTitle(
                String(team.getPreference(TeamPreference.CitationStyle)),
              )}
            </Text>
            {can.update && (
              <Link to={settingsPath("details")}>{t("Change")}</Link>
            )}
          </Flex>
        </SettingRow>
      </SettingsSection>
    </Scene>
  );
}

export default observer(CitationSettings);
