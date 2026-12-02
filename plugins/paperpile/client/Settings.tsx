import { observer } from "mobx-react";
import { BookmarkIcon } from "outline-icons";
import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import { toast } from "sonner";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Heading from "~/components/Heading";
import Input from "~/components/Input";
import Scene from "~/components/Scene";
import Text from "~/components/Text";
import { client } from "~/utils/ApiClient";
import { paperpileStatus } from "./paperpileSearch";

function PaperpileSettings() {
  const { t } = useTranslation();
  const [connected, setConnected] = React.useState<boolean | undefined>();
  const [apiKey, setApiKey] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    void paperpileStatus(true).then(setConnected);
  }, []);

  const connect = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await client.post("/paperpile.connect", { apiKey: apiKey.trim() });
      setApiKey("");
      setConnected(await paperpileStatus(true));
      toast.success(t("Paperpile connected"));
    } catch (err) {
      toast.error(errToString(err));
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    await client.post("/paperpile.disconnect");
    setConnected(await paperpileStatus(true));
  };

  return (
    <Scene title="Paperpile" icon={<BookmarkIcon />}>
      <Heading>Paperpile</Heading>
      <Text as="p" type="secondary">
        <Trans>
          Connect your Paperpile library to search it when you insert a citation
          with [@. The key is stored encrypted and is only used to search your
          own library.
        </Trans>
      </Text>
      {connected === undefined ? null : connected ? (
        <Flex gap={12} align="center">
          <Text>{t("Your Paperpile library is connected.")}</Text>
          <Button neutral onClick={disconnect}>
            {t("Disconnect")}
          </Button>
        </Flex>
      ) : (
        <form onSubmit={connect}>
          <Input
            type="password"
            label={t("API key")}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            autoComplete="off"
            flex
          />
          <Button type="submit" disabled={saving || apiKey.trim().length < 10}>
            {saving ? `${t("Connecting")}…` : t("Connect")}
          </Button>
        </form>
      )}
    </Scene>
  );
}

export default observer(PaperpileSettings);
