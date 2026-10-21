/**
 * Editor di un modello di ripartizione, come quello del sito: nome, tipo di
 * entrata per cui si propone, predefinito, righe e prova dal vivo con un
 * importo. Con id `new` crea un modello; altrimenti lo modifica e permette
 * di duplicarlo o eliminarlo.
 */
import { useMemo, useState } from "react";
import { Alert, Switch, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import * as Crypto from "expo-crypto";
import { useTranslations } from "use-intl";
import {
  computeAllocation,
  validateTemplate,
  type AllocationLineInput,
  type TemplateIssueCode,
} from "@pocketly/domain/allocation";
import { parseAmountToCents, toMajor } from "@pocketly/domain/money";
import { INCOME_KINDS, type IncomeKind } from "@pocketly/domain/income";
import {
  useAction,
  useEnvelopes,
  useRefreshAll,
  useTemplate,
  type EnvelopeRow,
  type TemplateWithLines,
} from "@/data/queries";
import { api, ApiError, isNotFound } from "@/lib/api";
import { useMe } from "@/lib/session";
import { pocketTone, space, usePalette } from "@/lib/theme";
import { Picker } from "@/components/picker";
import {
  Button,
  Card,
  Chip,
  ChipRow,
  Empty,
  ErrorView,
  Field,
  Loading,
  Money,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

const ISSUE_CODES: readonly TemplateIssueCode[] = [
  "multiple_remainder",
  "missing_envelope",
  "negative_value",
  "percent_over_100",
  "empty_label",
  "no_lines",
];

/** Riga in modifica: importo e percentuale restano testo finche l'utente scrive. */
type Line = AllocationLineInput & { amountText: string; percentText: string };

/** Valore per i campi modificabili: numero semplice, senza valuta. */
function plainAmount(cents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(toMajor(cents, currency));
}

function toInputs(lines: Line[]): AllocationLineInput[] {
  return lines.map((line, index) => ({
    id: line.id,
    label: line.label,
    kind: line.kind,
    envelopeId: line.envelopeId,
    amountCents: line.kind === "fixed" ? line.amountCents : 0,
    percentBps: line.kind === "percent" ? line.percentBps : 0,
    percentBasis: line.percentBasis,
    priority: index + 1,
  }));
}

function newLine(envelopes: EnvelopeRow[], priority: number): Line {
  return {
    id: Crypto.randomUUID(),
    label: "",
    kind: "fixed",
    envelopeId: envelopes[0]?.id ?? null,
    amountCents: 0,
    percentBps: 0,
    percentBasis: "gross",
    priority,
    amountText: "",
    percentText: "0",
  };
}

export default function TemplateScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTranslations("templates");
  const tCommon = useTranslations("common");
  const creating = id === "new";

  const template = useTemplate(creating ? "" : id);
  const envelopes = useEnvelopes();
  const refresh = useRefreshAll();

  const header = (title: string) => (
    <Stack.Screen options={{ title, headerLargeTitleEnabled: false }} />
  );

  if (!creating && template.error && !template.data) {
    return (
      <>
        {header(t("title"))}
        {isNotFound(template.error) ? (
          <Empty title={tCommon("empty")} />
        ) : (
          <ErrorView error={template.error} onRetry={refresh} />
        )}
      </>
    );
  }
  if (envelopes.error && !envelopes.data) {
    return (
      <>
        {header(t("title"))}
        <ErrorView error={envelopes.error} onRetry={refresh} />
      </>
    );
  }
  if (!envelopes.data || (!creating && !template.data)) {
    return (
      <>
        {header(creating ? t("new") : t("title"))}
        <Loading />
      </>
    );
  }

  return (
    <>
      {header(creating ? t("new") : template.data!.name)}
      <TemplateForm
        // Dopo un salvataggio le righe tornano dal server: il form riparte da quelle.
        key={creating ? "new" : JSON.stringify(template.data)}
        template={creating ? undefined : template.data!}
        envelopes={envelopes.data}
      />
    </>
  );
}

function TemplateForm({
  template,
  envelopes,
}: {
  template?: TemplateWithLines;
  envelopes: EnvelopeRow[];
}) {
  const t = useTranslations("templates");
  const tPayday = useTranslations("payday");
  const tCommon = useTranslations("common");
  const message = useErrorMessage();
  const palette = usePalette();
  const me = useMe();
  const { locale, currency } = me;
  const readOnly = !me.canWrite;

  const [name, setName] = useState(template?.name ?? "");
  const [incomeKind, setIncomeKind] = useState<IncomeKind | null>(template?.incomeKind ?? null);
  const [isDefault, setIsDefault] = useState(template?.isDefault ?? false);
  const [lines, setLines] = useState<Line[]>(() =>
    template
      ? template.lines.map((line) => ({
          ...line,
          amountText: plainAmount(line.amountCents, currency, locale),
          percentText: String(line.percentBps / 100),
        }))
      : [newLine(envelopes, 1)],
  );
  const [preview, setPreview] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const envelopeById = useMemo(() => new Map(envelopes.map((envelope) => [envelope.id, envelope])), [envelopes]);
  const envelopeOptions = useMemo(
    () =>
      envelopes.map((envelope) => ({
        value: envelope.id,
        label: envelope.name,
        group: envelope.mainAccountName,
      })),
    [envelopes],
  );
  const kindOptions = INCOME_KINDS.map((kind) => ({ value: kind, label: tPayday(`kinds.${kind}`) }));

  const inputs = useMemo(() => toInputs(lines), [lines]);
  const previewCents = parseAmountToCents(preview, currency) ?? 0;
  const plan = useMemo(() => computeAllocation(previewCents, inputs), [previewCents, inputs]);
  const errors = useMemo(() => validateTemplate(inputs).filter((issue) => issue.level === "error"), [inputs]);

  function touch() {
    setSaved(false);
    setFailure(null);
  }

  function update(lineId: string, patch: Partial<Line>) {
    touch();
    setLines((rows) => rows.map((row) => (row.id === lineId ? { ...row, ...patch } : row)));
  }

  const save = useAction(() => {
    // Come il sito: una riga senza nome ne Pocket e una riga vuota, si scarta.
    const body = {
      name: name.trim(),
      isDefault,
      incomeKind,
      lines: inputs
        .filter((line) => line.label.trim() !== "" || line.envelopeId)
        .map((line) => ({ ...line, label: line.label.trim().slice(0, 120) })),
    };
    return template
      ? api.put<{ id: string }>(`/templates/${encodeURIComponent(template.id)}`, body)
      : api.post<{ id: string }>("/templates", body);
  });

  async function submit() {
    touch();
    if (name.trim() === "") {
      setFailure(tCommon("error"));
      return;
    }
    try {
      const result = await save.mutateAsync(undefined);
      if (template) setSaved(true);
      else router.replace(`/more/templates/${encodeURIComponent(result.id)}` as Href);
    } catch (error) {
      setFailure(
        error instanceof ApiError && (ISSUE_CODES as readonly string[]).includes(error.code)
          ? t(`issues.${error.code as TemplateIssueCode}`)
          : message(error),
      );
    }
  }

  return (
    <Screen>
      <Text variant="small" tone="secondary">
        {t("subtitle")}
      </Text>

      <Card>
        <Field
          label={tCommon("name")}
          value={name}
          onChangeText={(text) => {
            touch();
            setName(text);
          }}
          placeholder={t("namePlaceholder")}
          maxLength={60}
          editable={!readOnly}
        />
        <Picker
          label={t("incomeKind")}
          value={incomeKind}
          options={kindOptions}
          allowNone
          noneLabel={t("incomeKindAny")}
          disabled={readOnly}
          onChange={(value) => {
            touch();
            setIncomeKind((value as IncomeKind | null) ?? null);
          }}
        />
        <Text variant="caption" tone="muted">
          {t("incomeKindHelp")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontWeight: "600" }}>{t("isDefault")}</Text>
            <Text variant="caption" tone="muted">
              {t("isDefaultHelp")}
            </Text>
          </View>
          <Switch
            value={isDefault}
            disabled={readOnly}
            onValueChange={(value) => {
              touch();
              setIsDefault(value);
            }}
            trackColor={{ true: palette.accent }}
          />
        </View>
      </Card>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <Text variant="subheading" style={{ flex: 1 }}>
          {t("lines")}
        </Text>
        {readOnly ? null : (
          <Button
            title={`+ ${tPayday("addLine")}`}
            variant="secondary"
            size="sm"
            onPress={() => {
              touch();
              setLines((rows) => [...rows, newLine(envelopes, rows.length + 1)]);
            }}
          />
        )}
      </View>

      {lines.map((line) => {
        const envelope = line.envelopeId ? envelopeById.get(line.envelopeId) : undefined;
        const planned = plan.lines.find((row) => row.id === line.id)?.plannedCents ?? 0;
        return (
          <Card key={line.id} tone={line.kind === "remainder" ? "good" : "plain"}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              {envelope ? (
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: pocketTone(envelope.id).ink,
                  }}
                />
              ) : null}
              <View style={{ flex: 1 }}>
                <Field
                  value={line.label}
                  onChangeText={(label) => update(line.id, { label })}
                  placeholder={tPayday("lineLabelPlaceholder")}
                  accessibilityLabel={tPayday("lineLabelPlaceholder")}
                  maxLength={120}
                  editable={!readOnly}
                  style={{ fontWeight: "600" }}
                />
              </View>
              {readOnly ? null : (
                <Button
                  title={tCommon("delete")}
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    touch();
                    setLines((rows) => rows.filter((row) => row.id !== line.id));
                  }}
                />
              )}
            </View>

            <Picker
              label={tPayday("lineDestination")}
              value={line.envelopeId}
              options={envelopeOptions}
              placeholder={tPayday("chooseEnvelope")}
              disabled={readOnly}
              onChange={(envelopeId) => update(line.id, { envelopeId })}
            />

            <ChipRow>
              {(["fixed", "percent", "remainder"] as const).map((kind) => (
                <Chip
                  key={kind}
                  label={tPayday(`kindsLine.${kind}`)}
                  selected={line.kind === kind}
                  onPress={() => (readOnly ? undefined : update(line.id, { kind }))}
                />
              ))}
            </ChipRow>

            {line.kind === "fixed" ? (
              <Field
                value={line.amountText}
                onChangeText={(text) =>
                  update(line.id, {
                    amountText: text,
                    amountCents: parseAmountToCents(text, currency) ?? 0,
                  })
                }
                placeholder="0,00"
                keyboardType="decimal-pad"
                accessibilityLabel={tCommon("amount")}
                editable={!readOnly}
              />
            ) : line.kind === "percent" ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Field
                    value={line.percentText}
                    onChangeText={(text) =>
                      update(line.id, {
                        percentText: text,
                        percentBps: Math.round((Number(text.replace(",", ".")) || 0) * 100),
                      })
                    }
                    keyboardType="decimal-pad"
                    accessibilityLabel={tPayday("percent")}
                    editable={!readOnly}
                  />
                </View>
                <Text tone="muted">%</Text>
                {previewCents > 0 ? (
                  <Money cents={planned} currency={currency} locale={locale} compact />
                ) : null}
              </View>
            ) : (
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text variant="small" tone="secondary">
                  {tCommon("amount")}
                </Text>
                {previewCents > 0 ? (
                  <Money cents={planned} currency={currency} locale={locale} compact tone="good" />
                ) : (
                  <Text variant="small" tone="good" style={{ fontWeight: "600" }}>
                    {tPayday("kindsLine.remainder")}
                  </Text>
                )}
              </View>
            )}
          </Card>
        );
      })}

      <Card tone="soft">
        <Field
          label={t("preview")}
          hint={t("previewHelp")}
          value={preview}
          onChangeText={setPreview}
          placeholder="1.500,00"
          keyboardType="decimal-pad"
        />
        {previewCents > 0 ? (
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text variant="small" tone="secondary">
              {tPayday("unassigned")}
            </Text>
            <Money
              cents={plan.unassignedCents}
              currency={currency}
              locale={locale}
              compact
              tone={plan.unassignedCents === 0 ? "good" : "critical"}
            />
          </View>
        ) : null}
      </Card>

      {errors.length > 0 ? (
        <Text variant="small" tone="critical" style={{ fontWeight: "600" }}>
          {t(`issues.${errors[0]!.code}`)}
        </Text>
      ) : null}
      {failure ? (
        <Text variant="small" tone="critical" style={{ fontWeight: "600" }}>
          {failure}
        </Text>
      ) : null}
      {saved ? (
        <Text variant="small" tone="good" style={{ fontWeight: "600", textAlign: "center" }}>
          {tCommon("saved")}
        </Text>
      ) : null}

      {readOnly ? null : (
        <Button
          title={save.isPending ? tCommon("saving") : tCommon("save")}
          loading={save.isPending}
          disabled={errors.length > 0 || name.trim() === ""}
          onPress={() => void submit()}
        />
      )}

      {template && !readOnly ? <TemplateActions template={template} /> : null}
    </Screen>
  );
}

/** Duplica ed elimina, come sotto l'editor del sito. */
function TemplateActions({ template }: { template: TemplateWithLines }) {
  const t = useTranslations("templates");
  const tCommon = useTranslations("common");
  const message = useErrorMessage();
  const palette = usePalette();
  const templatePath = `/templates/${encodeURIComponent(template.id)}`;

  const duplicate = useAction(() =>
    api.post<{ id: string }>(`${templatePath}/duplicate`, { name: `${template.name} (2)`.slice(0, 80) }),
  );
  const remove = useAction(() => api.delete(templatePath));

  async function runDuplicate() {
    try {
      const { id } = await duplicate.mutateAsync(undefined);
      router.replace(`/more/templates/${encodeURIComponent(id)}` as Href);
    } catch (error) {
      Alert.alert(message(error));
    }
  }

  function confirmDelete() {
    Alert.alert(template.name, tCommon("deleteQuestion"), [
      { text: tCommon("cancel"), style: "cancel" },
      {
        text: tCommon("delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await remove.mutateAsync(undefined);
            router.back();
          } catch (error) {
            Alert.alert(message(error));
          }
        },
      },
    ]);
  }

  return (
    <View style={{ flexDirection: "row", gap: space.sm }}>
      <Button
        style={{ flex: 1 }}
        title={t("duplicate")}
        variant="secondary"
        loading={duplicate.isPending}
        onPress={() => void runDuplicate()}
      />
      <Button
        style={{ flex: 1, borderColor: palette.critical }}
        title={tCommon("delete")}
        variant="ghost"
        loading={remove.isPending}
        onPress={confirmDelete}
      />
    </View>
  );
}
