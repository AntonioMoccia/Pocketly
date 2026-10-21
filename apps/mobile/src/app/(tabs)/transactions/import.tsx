/**
 * Import di un estratto conto CSV, come sul sito: si sceglie conto e file,
 * l'anteprima non scrive nulla, la conferma scrive. Il file viene letto sul
 * telefono e viaggia come testo dentro il JSON, come fa la Server Action del
 * sito: niente upload multipart. Sotto, gli import recenti da annullare.
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { router, Stack, type Href } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "use-intl";
import { formatDate } from "@pocketly/domain/date";
import {
  useAccounts,
  useImportBatches,
  useRefreshAll,
  type ImportPreview,
  type ImportResult,
} from "@/data/queries";
import { ApiError, api } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space, usePalette } from "@/lib/theme";
import { Picker } from "@/components/picker";
import {
  Badge,
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  Empty,
  ErrorView,
  ListRow,
  Loading,
  Money,
  Notice,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

// Stesso tetto del sito e dell'API.
const MAX_BYTES = 5_000_000;
const PREVIEW_ROWS = 12;
const DELIMITERS = [
  { value: "", label: null },
  { value: ",", label: "," },
  { value: ";", label: ";" },
  { value: "\t", label: "Tab" },
] as const;
const DATE_FORMATS = ["", "DD/MM/YYYY", "MM/DD/YYYY"] as const;

type PickedFile = { uri: string; name: string; size?: number };
type ImportAccount = { id: string; name: string; mainAccountName: string; currency: string };

/** Scrittura con la stessa regola di `useAction`: dopo, si rilegge tutto. */
function useWrite<TInput, TResult>(run: (input: TInput) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: run, onSuccess: () => client.invalidateQueries() });
}

export default function ImportScreen() {
  const t = useTranslations("import");
  const accounts = useAccounts();
  const refresh = useRefreshAll();

  const title = <Stack.Screen options={{ title: t("title"), headerLargeTitleEnabled: false }} />;

  if (accounts.error && !accounts.data) {
    return (
      <>
        {title}
        <ErrorView error={accounts.error} onRetry={refresh} />
      </>
    );
  }
  if (!accounts.data) {
    return (
      <>
        {title}
        <Loading />
      </>
    );
  }

  // L'estratto conto e del conto: il Pocket di default non si sceglie a
  // parte, gli altri Pocket stanno sotto il nome del loro conto.
  const names = new Map(accounts.data.map((account) => [account.id, account.name]));
  const options: ImportAccount[] = accounts.data
    .filter((account) => !account.isDefault && !account.archived)
    .map((account) => ({
      id: account.id,
      name: account.name,
      mainAccountName: account.parentId ? (names.get(account.parentId) ?? account.name) : account.name,
      currency: account.currency,
    }));

  return (
    <>
      {title}
      <ImportWizard accounts={options} />
    </>
  );
}

function ImportWizard({ accounts }: { accounts: ImportAccount[] }) {
  const t = useTranslations("import");
  const tCommon = useTranslations("common");
  const tMobile = useTranslations("mobile");
  const me = useMe();
  const { locale } = me;
  const palette = usePalette();
  const message = useErrorMessage();
  const refresh = useRefreshAll();
  const batches = useImportBatches();

  const [accountId, setAccountId] = useState<string | null>(accounts[0]?.id ?? null);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [delimiter, setDelimiter] = useState<string>("");
  const [dateFormat, setDateFormat] = useState<string>("");
  const [advanced, setAdvanced] = useState(false);
  const [showRows, setShowRows] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    data: ImportPreview;
    accountId: string;
    filename: string;
  } | null>(null);

  // L'anteprima non scrive nulla: niente rilettura dei dati.
  const read = useMutation({
    mutationFn: async (input: {
      accountId: string;
      file: PickedFile;
      delimiter: string;
      dateFormat: string;
    }) => {
      // Il file scelto e una copia nella cache dell'app: fetch lo legge come testo.
      const response = await fetch(input.file.uri);
      const text = await response.text();
      return api.post<ImportPreview>("/imports/preview", {
        accountId: input.accountId,
        text,
        delimiter: input.delimiter || undefined,
        dateFormat: input.dateFormat || undefined,
      });
    },
  });
  const commit = useWrite((input: { accountId: string; filename: string; preview: ImportPreview }) =>
    api.post<ImportResult>("/imports", input),
  );
  const undo = useWrite((batchId: string) => api.delete(`/imports/${encodeURIComponent(batchId)}`));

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
    if (!accountId) return;
    if (!file) {
      setReadError(t("noFile"));
      return;
    }
    if (file.size !== undefined && file.size > MAX_BYTES) {
      setReadError(t("tooLarge"));
      return;
    }
    setReadError(null);
    try {
      const data = await read.mutateAsync({ accountId, file, delimiter, dateFormat });
      setPreview({ data, accountId, filename: file.name });
      setShowRows(false);
    } catch (error) {
      // Stessi messaggi del sito: colonne mancanti, oppure l'errore generico.
      setReadError(
        error instanceof ApiError && error.code === "importColumns"
          ? t("columnsMissing")
          : error instanceof ApiError && error.status !== 0
            ? tCommon("error")
            : message(error),
      );
    }
  }

  async function submitCommit() {
    if (!preview) return;
    try {
      await commit.mutateAsync({
        accountId: preview.accountId,
        filename: preview.filename || "estratto.csv",
        preview: preview.data,
      });
      // Come il sito: a import fatto si torna alla lista dei movimenti.
      router.dismissTo("/transactions" as Href);
    } catch (error) {
      Alert.alert(tCommon("error"), message(error));
    }
  }

  function restart() {
    setPreview(null);
    setFile(null);
    setReadError(null);
    read.reset();
  }

  function confirmUndo(batchId: string) {
    Alert.alert(t("undo"), t("undoQuestion"), [
      { text: tCommon("cancel"), style: "cancel" },
      {
        text: t("undoConfirm"),
        style: "destructive",
        onPress: () => {
          undo.mutateAsync(batchId).catch((error: unknown) => Alert.alert(t("undo"), message(error)));
        },
      },
    ]);
  }

  if (!me.canWrite) {
    return (
      <Screen>
        <Notice tone="warning">{tMobile("errors.forbidden")}</Notice>
      </Screen>
    );
  }

  const data = preview?.data;
  const chosen = accounts.find((account) => account.id === preview?.accountId);
  const example = data?.rows.find((row) => !row.duplicate) ?? data?.rows[0];

  // Campo di Pocketly -> colonna del file, con un valore d'esempio.
  const mapping = data
    ? [
        { field: tCommon("date"), column: data.columnMap.date, sample: example?.date },
        { field: t("fieldDescription"), column: data.columnMap.description, sample: example?.description },
        {
          field: tCommon("amount"),
          column:
            data.columnMap.amount ??
            [data.columnMap.debit, data.columnMap.credit].filter(Boolean).join(" / "),
          sample: example ? (example.amountCents / 100).toFixed(2) : undefined,
        },
        { field: tCommon("currency"), column: data.columnMap.currency, sample: example?.currency ?? undefined },
        { field: t("fieldCounterparty"), column: data.columnMap.counterparty, sample: undefined },
      ].filter((row) => row.column)
    : [];

  const steps = [t("stepFile"), t("stepColumns"), t("stepCategorize")];
  const current = data ? 2 : 1;

  return (
    <Screen refreshing={batches.isRefetching} onRefresh={refresh}>
      <Text variant="small" tone="secondary">
        {t("subtitle")}
      </Text>

      <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
        {steps.map((label, index) => {
          const number = index + 1;
          return (
            <Badge
              key={label}
              label={`${number < current ? "✓" : number} ${label}`}
              tone={number < current ? "good" : number === current ? "warning" : "soft"}
            />
          );
        })}
      </View>

      {accounts.length === 0 ? <Empty title={tCommon("empty")} /> : null}

      {data && preview ? (
        <>
          <Card>
            <ListRow
              title={preview.filename}
              subtitle={t("fileRows", { count: data.counts.total })}
              left={
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 14,
                    backgroundColor: palette.surface2,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text variant="caption" tone="secondary" style={{ fontWeight: "800" }}>
                    CSV
                  </Text>
                </View>
              }
            />
            <Divider />
            <View style={{ gap: 2 }}>
              <Text variant="caption" tone="secondary" style={{ fontWeight: "600" }}>
                {t("account")}
              </Text>
              <Text style={{ fontWeight: "600" }}>
                {chosen
                  ? chosen.mainAccountName === chosen.name
                    ? chosen.name
                    : `${chosen.mainAccountName} · ${chosen.name}`
                  : "—"}
              </Text>
            </View>
            <Button title={t("changeFile")} variant="ghost" size="sm" onPress={restart} />
          </Card>

          <Card>
            <Text variant="subheading">{t("columns")}</Text>
            <View>
              {mapping.map((row, index) => (
                <View key={row.field}>
                  {index > 0 ? <Divider /> : null}
                  <ListRow
                    title={row.field}
                    subtitle={`${t("fileColumn")}: ${row.column}`}
                    right={
                      <Text
                        variant="small"
                        tone="secondary"
                        numberOfLines={1}
                        style={{ maxWidth: 140 }}
                      >
                        {row.sample ?? "—"}
                      </Text>
                    }
                  />
                </View>
              ))}
            </View>

            <Button
              title={t("rowsPreview", { count: data.rows.length })}
              variant="secondary"
              size="sm"
              onPress={() => setShowRows((value) => !value)}
            />
            {showRows ? (
              <View>
                {data.rows.slice(0, PREVIEW_ROWS).map((row, index) => (
                  <View key={`${row.fingerprint}-${index}`}>
                    {index > 0 ? <Divider /> : null}
                    <ListRow
                      title={row.description}
                      subtitle={
                        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                          <Text variant="caption" tone="muted">
                            {formatDate(row.date, locale)}
                          </Text>
                          <Badge
                            label={
                              row.duplicate
                                ? t("rowDuplicate")
                                : row.categoryId
                                  ? t("rowCategorized")
                                  : t("rowToCategorize")
                            }
                            tone={row.duplicate ? "soft" : row.categoryId ? "good" : "warning"}
                          />
                        </View>
                      }
                      right={
                        <Money
                          cents={row.amountCents}
                          currency={row.currency ?? chosen?.currency ?? "EUR"}
                          locale={locale}
                          tone={row.duplicate ? "muted" : undefined}
                        />
                      }
                    />
                  </View>
                ))}
                {data.rows.length > PREVIEW_ROWS ? (
                  <Text variant="caption" tone="muted">
                    {t("moreRows", { count: data.rows.length - PREVIEW_ROWS })}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {data.errors.length > 0 ? (
              <Text variant="small" tone="warning">
                {t("rowErrors", { count: data.errors.length })}
              </Text>
            ) : null}
          </Card>

          <Card tone="accent">
            <Text variant="subheading">{t("summary")}</Text>
            <View style={{ gap: space.xs }}>
              <SummaryRow label={t("rowsInFile")} value={data.counts.total} />
              <SummaryRow label={t("alreadyImported")} value={data.counts.duplicates} muted />
              <Divider />
              <SummaryRow label={t("newTransactions")} value={data.counts.fresh} strong />
              <SummaryRow label={t("categorizedByRules")} value={data.counts.categorized} indent />
              <SummaryRow label={t("toCategorize")} value={data.counts.uncategorized} indent />
            </View>
            {data.counts.fresh > 0 ? (
              <Notice>
                {t("ratePreview", {
                  percent: Math.round((data.counts.categorized / Math.max(1, data.counts.fresh)) * 100),
                })}
              </Notice>
            ) : null}
            <Button
              title={
                commit.isPending
                  ? t("importing")
                  : data.counts.fresh === 0
                    ? t("nothingNew")
                    : t("importCount", { count: data.counts.fresh })
              }
              loading={commit.isPending}
              disabled={data.counts.fresh === 0}
              onPress={() => void submitCommit()}
            />
          </Card>
        </>
      ) : accounts.length > 0 ? (
        <Card>
          <Text variant="subheading">{t("step1")}</Text>
          <View style={{ gap: 6 }}>
            <Picker
              label={t("account")}
              value={accountId}
              options={accounts.map((account) => ({
                value: account.id,
                label: account.name,
                detail: account.currency,
                group: account.mainAccountName,
              }))}
              onChange={(value) => value && setAccountId(value)}
            />
            <Text variant="caption" tone="muted">
              {t("accountHelp")}
            </Text>
          </View>

          <View style={{ gap: 6 }}>
            <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
              {t("file")}
            </Text>
            {file ? (
              <ListRow title={file.name} onPress={() => void pick()} chevron={false} />
            ) : null}
            <Button
              title={file ? t("changeFile") : t("file")}
              variant="secondary"
              onPress={() => void pick()}
            />
            <Text variant="caption" tone="muted">
              {t("fileHelp")}
            </Text>
          </View>

          <Button
            title={t("advanced")}
            variant="ghost"
            size="sm"
            onPress={() => setAdvanced((value) => !value)}
          />
          {advanced ? (
            <View style={{ gap: space.md }}>
              <View style={{ gap: 6 }}>
                <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
                  {t("delimiter")}
                </Text>
                <ChipRow>
                  {DELIMITERS.map((option) => (
                    <Chip
                      key={option.value || "auto"}
                      label={option.label ?? t("auto")}
                      selected={delimiter === option.value}
                      onPress={() => setDelimiter(option.value)}
                    />
                  ))}
                </ChipRow>
                <Text variant="caption" tone="muted">
                  {t("delimiterHelp")}
                </Text>
              </View>
              <View style={{ gap: 6 }}>
                <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
                  {t("dateFormat")}
                </Text>
                <ChipRow>
                  {DATE_FORMATS.map((format) => (
                    <Chip
                      key={format || "auto"}
                      label={format || t("auto")}
                      selected={dateFormat === format}
                      onPress={() => setDateFormat(format)}
                    />
                  ))}
                </ChipRow>
              </View>
            </View>
          ) : null}

          {readError ? (
            <Text variant="small" tone="critical">
              {readError}
            </Text>
          ) : null}

          <Button
            title={read.isPending ? t("reading") : t("readFile")}
            loading={read.isPending}
            disabled={!accountId}
            onPress={() => void submitRead()}
          />
        </Card>
      ) : null}

      <Card>
        <View style={{ gap: 4 }}>
          <Text variant="subheading">{t("recentTitle")}</Text>
          <Text variant="small" tone="secondary">
            {t("undoHint")}
          </Text>
        </View>
        {batches.error && !batches.data ? (
          <Text variant="small" tone="critical">
            {message(batches.error)}
          </Text>
        ) : !batches.data ? null : batches.data.length === 0 ? (
          <Text variant="small" tone="muted">
            {t("recentEmpty")}
          </Text>
        ) : (
          <View>
            {batches.data.map((batch, index) => (
              <View key={batch.id}>
                {index > 0 ? <Divider /> : null}
                <ListRow
                  title={batch.filename}
                  subtitle={`${t("recentRow", {
                    account: batch.accountName ?? "?",
                    date: formatDate(String(batch.createdAt).slice(0, 10), locale),
                  })} · ${t("recentCounts", {
                    remaining: batch.remainingCount,
                    skipped: batch.skippedCount,
                  })}`}
                  right={
                    <Button
                      title={t("undo")}
                      variant="ghost"
                      size="sm"
                      disabled={undo.isPending}
                      onPress={() => confirmUndo(batch.id)}
                    />
                  }
                />
              </View>
            ))}
          </View>
        )}
      </Card>
    </Screen>
  );
}

function SummaryRow({
  label,
  value,
  muted,
  strong,
  indent,
}: {
  label: string;
  value: number;
  muted?: boolean;
  strong?: boolean;
  indent?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        gap: space.md,
        paddingLeft: indent ? space.md : 0,
      }}
    >
      <Text variant="small" tone={muted ? "muted" : "secondary"}>
        {label}
      </Text>
      <Text
        variant="small"
        numeric
        tone={strong ? "ink" : "secondary"}
        style={{ fontWeight: strong ? "800" : "600" }}
      >
        {value}
      </Text>
    </View>
  );
}
