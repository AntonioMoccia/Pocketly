/**
 * Import da Notion in due tempi, come sul sito: prima si guarda cosa
 * entrerebbe, poi si conferma. Le righe gia presenti si vedono marcate,
 * cosi ripetere l'import non crea doppioni.
 */
import { useState } from "react";
import { View } from "react-native";
import { Stack } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import type { NotionImportResult, NotionKind, NotionPreview } from "@api/data/notion-import";
import { useAction } from "@/data/queries";
import { readPickedFile } from "@/data/settings";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import {
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  ListRow,
  Notice,
  Screen,
  Text,
} from "@/components/ui";

/** Lo stesso limite del sito per il file CSV. */
const MAX_BYTES = 5_000_000;
const PREVIEW_ROWS = 20;
const KINDS: NotionKind[] = ["accounts", "contributions"];

type PickedFile = { uri: string; name: string; size?: number };

export default function NotionScreen() {
  const t = useTranslations("notion");
  const tCommon = useTranslations("common");
  const tImport = useTranslations("import");
  const tMobile = useTranslations("mobile");
  const me = useMe();
  const [kind, setKind] = useState<NotionKind>("accounts");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [preview, setPreview] = useState<NotionPreview | null>(null);
  const [commitResult, setCommitResult] = useState<
    { status: "success"; created: number; skipped: number } | { status: "error" } | null
  >(null);

  const read = useAction(async (input: { kind: NotionKind; file: PickedFile }) =>
    api.post<NotionPreview>("/notion/preview", {
      kind: input.kind,
      text: await readPickedFile(input.file.uri),
    }),
  );
  const commit = useAction((value: NotionPreview) =>
    api.post<NotionImportResult>("/notion/commit", { preview: value }),
  );

  async function pick() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ["text/csv", "text/comma-separated-values", "text/plain", "application/vnd.ms-excel"],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const asset = picked.assets[0];
    setReadError(null);
    setFile({ uri: asset.uri, name: asset.name, size: asset.size });
  }

  async function submitRead() {
    if (!file) return setReadError(t("noFile"));
    if (file.size !== undefined && file.size > MAX_BYTES) return setReadError(tImport("tooLarge"));
    setReadError(null);
    try {
      setPreview(await read.mutateAsync({ kind, file }));
      setCommitResult(null);
    } catch (error) {
      setReadError(
        error instanceof ApiError && error.code === "notionColumns"
          ? t("columnsMissing")
          : tCommon("error"),
      );
    }
  }

  async function submitCommit() {
    if (!preview) return;
    try {
      const result = await commit.mutateAsync(preview);
      setCommitResult({ status: "success", created: result.created, skipped: result.skipped });
    } catch {
      setCommitResult({ status: "error" });
    }
  }

  const importable =
    preview?.kind === "accounts"
      ? preview.rows.filter((row) => !row.duplicate).length
      : (preview?.rows.filter((row) => !row.unknownAccount).length ?? 0);

  // Come sul sito: il viewer vede solo l'avviso, senza scegliere ne leggere file.
  if (!me.canWrite) {
    return (
      <>
        <Stack.Screen options={{ title: t("title"), headerLargeTitleEnabled: false }} />
        <Screen>
          <Text variant="small" tone="secondary">
            {t("subtitle")}
          </Text>
          <Notice tone="warning">{tMobile("errors.forbidden")}</Notice>
        </Screen>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: t("title"), headerLargeTitleEnabled: false }} />
      <Screen>
        <Text variant="small" tone="secondary">
          {t("subtitle")}
        </Text>

        <Card>
          <View style={{ gap: 6 }}>
            <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
              {t("what")}
            </Text>
            <ChipRow>
              {KINDS.map((value) => (
                <Chip
                  key={value}
                  label={t(`kinds.${value}`)}
                  selected={kind === value}
                  onPress={() => setKind(value)}
                />
              ))}
            </ChipRow>
            <Text variant="caption" tone="muted">
              {t("whatHelp")}
            </Text>
          </View>

          <View style={{ gap: 6 }}>
            <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
              {t("file")}
            </Text>
            {file ? <ListRow title={file.name} onPress={() => void pick()} chevron={false} /> : null}
            <Button
              title={file ? tImport("changeFile") : tMobile("settings.chooseFile")}
              variant="secondary"
              onPress={() => void pick()}
            />
            <Text variant="caption" tone="muted">
              {t("fileHelp")}
            </Text>
          </View>

          {readError ? <Text tone="critical">{readError}</Text> : null}

          <Button
            title={read.isPending ? t("reading") : t("readFile")}
            loading={read.isPending}
            onPress={() => void submitRead()}
          />
        </Card>

        {preview ? (
          <Card style={{ gap: space.sm }}>
            <Text variant="heading">{t("preview")}</Text>
            <Text variant="small" tone="secondary">
              {t("previewCount", { total: preview.rows.length, importable })}
            </Text>

            {preview.errors.length > 0 ? (
              <Notice tone="warning">{preview.errors.slice(0, 3).join(" · ")}</Notice>
            ) : null}

            <View>
              {preview.kind === "accounts"
                ? preview.rows.slice(0, PREVIEW_ROWS).map((row, index) => (
                    <View key={index}>
                      {index > 0 ? <Divider /> : null}
                      <ListRow
                        title={row.name}
                        subtitle={`${t("institution")}: ${row.institution ?? "—"} · ${t("parent")}: ${row.parent ?? "—"}`}
                        right={
                          <View style={{ alignItems: "flex-end", gap: 2 }}>
                            <Text variant="small" numeric style={{ fontWeight: "700" }}>
                              {row.balanceCents === null
                                ? "—"
                                : formatMoney(row.balanceCents, row.currency, me.locale, {
                                    compact: true,
                                  })}
                            </Text>
                            <Text variant="caption" tone={row.duplicate ? "muted" : "good"}>
                              {row.duplicate ? t("rowExists") : t("rowNew")}
                            </Text>
                          </View>
                        }
                      />
                    </View>
                  ))
                : preview.rows.slice(0, PREVIEW_ROWS).map((row, index) => (
                    <View key={index}>
                      {index > 0 ? <Divider /> : null}
                      <ListRow
                        title={row.accountName}
                        subtitle={row.date}
                        right={
                          <View style={{ alignItems: "flex-end", gap: 2 }}>
                            <Text variant="small" numeric style={{ fontWeight: "700" }}>
                              {formatMoney(
                                row.kind === "withdrawal" ? -row.amountCents : row.amountCents,
                                me.currency,
                                me.locale,
                                { compact: true },
                              )}
                            </Text>
                            <Text variant="caption" tone={row.unknownAccount ? "critical" : "good"}>
                              {row.unknownAccount ? t("rowNoAccount") : t("rowNew")}
                            </Text>
                          </View>
                        }
                      />
                    </View>
                  ))}
            </View>

            {preview.rows.length > PREVIEW_ROWS ? (
              <Text variant="caption" tone="muted">
                {t("moreRows", { count: preview.rows.length - PREVIEW_ROWS })}
              </Text>
            ) : null}

            {commitResult?.status === "success" ? (
              <Text tone="good">
                {t("done", { created: commitResult.created, skipped: commitResult.skipped })}
              </Text>
            ) : null}
            {commitResult?.status === "error" ? <Text tone="critical">{tCommon("error")}</Text> : null}

            <Button
              title={
                commit.isPending
                  ? t("importing")
                  : importable === 0
                    ? t("nothingNew")
                    : t("importCount", { count: importable })
              }
              loading={commit.isPending}
              disabled={importable === 0}
              onPress={() => void submitCommit()}
            />
          </Card>
        ) : null}
      </Screen>
    </>
  );
}
