/**
 * Dati, come la scheda del sito: export JSON e CSV, import di estratti conto
 * e da Notion, ripristino di un backup (solo owner).
 *
 * L'export si scarica in un file, con lo stesso nome del download del sito,
 * e passa al foglio di condivisione del sistema (salva in File, invia, AirDrop).
 */
import { useState } from "react";
import { Alert, Switch, View } from "react-native";
import { router, Stack, type Href } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { useTranslations } from "use-intl";
import { useAction } from "@/data/queries";
import { readPickedFile, shareExport } from "@/data/settings";
import { api } from "@/lib/api";
import { useMe, useSession } from "@/lib/session";
import { space, usePalette } from "@/lib/theme";
import { Button, Card, ListRow, Screen, Text, useErrorMessage } from "@/components/ui";

/** Lo stesso limite del sito per il file di backup. */
const MAX_BYTES = 30_000_000;

type PickedFile = { uri: string; name: string; size?: number };

export default function DataScreen() {
  const t = useTranslations("settings");
  const me = useMe();
  const message = useErrorMessage();
  const [exporting, setExporting] = useState<"json" | "csv" | null>(null);

  async function exportData(format: "json" | "csv") {
    setExporting(format);
    try {
      await shareExport(format);
    } catch (error) {
      Alert.alert(format === "json" ? t("exportJson") : t("exportCsv"), message(error));
    } finally {
      setExporting(null);
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: t("data"), headerLargeTitleEnabled: false }} />
      <Screen>
        <Text variant="small" tone="secondary">
          {t("dataDesc")}
        </Text>
        <Card>
          <Button
            title={t("exportJson")}
            variant="secondary"
            loading={exporting === "json"}
            disabled={exporting !== null}
            onPress={() => void exportData("json")}
          />
          <Button
            title={t("exportCsv")}
            variant="secondary"
            loading={exporting === "csv"}
            disabled={exporting !== null}
            onPress={() => void exportData("csv")}
          />
          {/* Come sul sito: il viewer esporta ma non importa. */}
          {me.canWrite ? (
            <>
              <Button
                title={t("importCsv")}
                variant="secondary"
                onPress={() => router.push("/transactions/import" as Href)}
              />
              <Button
                title={t("importNotion")}
                variant="secondary"
                onPress={() => router.push("/more/settings/notion" as Href)}
              />
            </>
          ) : null}
          <Text variant="caption" tone="muted">
            {t("exportHelp")}
          </Text>
          <Text variant="caption" tone="muted">
            {t("backupHelp")}
          </Text>
        </Card>
        {me.isOwner ? <RestoreForm /> : null}
      </Screen>
    </>
  );
}

/**
 * Ripristino da un backup JSON. Sostituisce tutto: la conferma e
 * obbligatoria, e il messaggio dice cosa e stato caricato.
 */
function RestoreForm() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const tImport = useTranslations("import");
  const tMobile = useTranslations("mobile.settings");
  const palette = usePalette();
  const session = useSession();
  const [file, setFile] = useState<PickedFile | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<
    | { status: "error"; text: string }
    | { status: "success"; accounts: number; transactions: number }
    | null
  >(null);

  const restore = useAction((payload: unknown) =>
    api.post<{ restored: Record<string, number> }>("/backup/restore", payload),
  );

  async function pick() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ["application/json", "text/json", "text/plain"],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    setResult(null);
    setFile({ uri: asset.uri, name: asset.name, size: asset.size });
  }

  async function submit() {
    if (!file) return setResult({ status: "error", text: t("restoreNoFile") });
    if (file.size !== undefined && file.size > MAX_BYTES) {
      return setResult({ status: "error", text: t("restoreTooLarge") });
    }
    if (!confirmed) return setResult({ status: "error", text: t("restoreConfirmMissing") });

    setResult(null);
    let payload: unknown;
    try {
      payload = JSON.parse(await readPickedFile(file.uri));
    } catch {
      return setResult({ status: "error", text: t("restoreInvalid") });
    }
    try {
      const { restored } = await restore.mutateAsync(payload);
      // Il backup porta anche nome, valuta e fuso dell'household.
      await session.refreshMe().catch(() => undefined);
      setResult({
        status: "success",
        accounts: restored.accounts ?? 0,
        transactions: restored.transactions ?? 0,
      });
    } catch {
      setResult({ status: "error", text: tCommon("error") });
    }
  }

  return (
    <Card style={{ borderColor: palette.critical }}>
      <Text variant="subheading">{t("restore")}</Text>
      <Text variant="small" tone="secondary">
        {t("restoreDesc")}
      </Text>

      <View style={{ gap: 6 }}>
        <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
          {t("restoreFile")}
        </Text>
        {file ? <ListRow title={file.name} onPress={() => void pick()} chevron={false} /> : null}
        <Button
          title={file ? tImport("changeFile") : tMobile("chooseFile")}
          variant="secondary"
          onPress={() => void pick()}
        />
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <Switch
          value={confirmed}
          onValueChange={setConfirmed}
          trackColor={{ true: palette.critical }}
        />
        <Text variant="small" style={{ flex: 1 }}>
          {t("restoreConfirm")}
        </Text>
      </View>

      {result?.status === "error" ? <Text tone="critical">{result.text}</Text> : null}
      {result?.status === "success" ? (
        <Text tone="good">
          {t("restoreDone", { accounts: result.accounts, transactions: result.transactions })}
        </Text>
      ) : null}

      <Button
        title={restore.isPending ? t("restoring") : t("restoreButton")}
        variant="danger"
        loading={restore.isPending}
        onPress={() => void submit()}
      />
    </Card>
  );
}
