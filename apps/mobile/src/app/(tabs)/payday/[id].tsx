/**
 * Il wizard di una ripartizione, come quello del sito: Ripartizione,
 * Bonifici e, solo se la ripartizione tocca conti aggiornati a mano, Saldi.
 * L'importo dell'entrata si corregge dentro la ripartizione. La chiusura sta
 * nell'ultimo passo: Saldi se c'e, altrimenti Bonifici.
 */
import { useMemo, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import * as Crypto from "expo-crypto";
import { useTranslations } from "use-intl";
import { computeAllocation, type AllocationLineInput } from "@pocketly/domain/allocation";
import { parseAmountToCents, toMajor } from "@pocketly/domain/money";
import { formatDate, today } from "@pocketly/domain/date";
import {
  useAccounts,
  useAction,
  useBankConnections,
  useEnvelopes,
  usePayday,
  useRefreshAll,
  useTemplates,
  type AccountWithBalance,
  type EnvelopeRow,
  type PaydayRow,
} from "@/data/queries";
import { api, ApiError, isNotFound } from "@/lib/api";
import { useMe } from "@/lib/session";
import { pocketTone, radius, space, usePalette } from "@/lib/theme";
import { Picker } from "@/components/picker";
import { BalancesPanel } from "@/components/balances-panel";
import {
  Badge,
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  Empty,
  ErrorView,
  Field,
  Icon,
  Loading,
  Money,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

type Allocation = PaydayRow["allocations"][number];

/** Riga in modifica: gli importi restano testo finche l'utente scrive. */
type Line = Allocation & { amountText: string; percentText: string };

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
    amountCents: line.kind === "fixed" ? line.plannedCents : 0,
    percentBps: line.kind === "percent" ? line.percentBps : 0,
    percentBasis: line.percentBasis,
    priority: index + 1,
  }));
}

export default function PaydayWizardScreen() {
  const { id, step: stepParam } = useLocalSearchParams<{ id: string; step?: string }>();
  const t = useTranslations("payday");
  const tCommon = useTranslations("common");
  const me = useMe();
  const { locale } = me;
  const now = today(me.household.timezone);

  const payday = usePayday(id);
  const envelopes = useEnvelopes();
  const accounts = useAccounts();
  const templates = useTemplates();
  // Le connessioni servono solo a capire se il passo Saldi serve: senza
  // permesso di leggerle si mostra comunque.
  const connections = useBankConnections();
  const refresh = useRefreshAll();
  const [step, setStep] = useState(Number(stepParam ?? "2"));
  // Fuori dal passo: dopo un salvataggio le righe tornano dal server e il
  // passo riparte, ma la conferma deve restare.
  const [saved, setSaved] = useState(false);

  const header = (title: string) => (
    <Stack.Screen options={{ title, headerLargeTitleEnabled: false }} />
  );

  if (payday.error && !payday.data) {
    return (
      <>
        {header(t("title"))}
        {isNotFound(payday.error) ? (
          <Empty title={tCommon("empty")} />
        ) : (
          <ErrorView error={payday.error} onRetry={refresh} />
        )}
      </>
    );
  }
  const error = envelopes.error ?? accounts.error;
  if (error && !(envelopes.data && accounts.data)) {
    return (
      <>
        {header(t("title"))}
        <ErrorView error={error} onRetry={refresh} />
      </>
    );
  }
  if (!payday.data || !envelopes.data || !accounts.data) {
    return (
      <>
        {header(t("title"))}
        <Loading />
      </>
    );
  }

  const row = payday.data;
  const accountRow = new Map(accounts.data.map((account) => [account.id, account]));

  // Il passo Saldi serve solo per i conti che non si aggiornano dalla banca.
  const linked = new Set(
    (connections.data ?? []).flatMap((connection) =>
      connection.accounts.flatMap((bankAccount) => (bankAccount.accountId ? [bankAccount.accountId] : [])),
    ),
  );
  const fromBank = (accountId: string) => {
    const account = accountRow.get(accountId);
    if (linked.has(accountId)) return true;
    return Boolean(account?.parentId && (account.isDefault || account.virtual) && linked.has(account.parentId));
  };
  const envelopeAccount = new Map(envelopes.data.map((envelope) => [envelope.id, envelope.accountId]));
  const needsBalances = row.allocations.some((line) => {
    const accountId = line.envelopeId ? envelopeAccount.get(line.envelopeId) : undefined;
    return accountId ? !fromBank(accountId) : false;
  });

  const steps = needsBalances ? [2, 3, 4] : [2, 3];
  const current = steps.includes(step) ? step : 2;
  const position = steps.indexOf(current) + 1;
  const last = steps[steps.length - 1];

  const month = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${row.date}T00:00:00Z`),
  );
  const title = t("titleFor", { month });
  const templateName = templates.data?.find((template) => template.id === row.templateId)?.name ?? null;

  return (
    <>
      {header(title)}
      <Screen refreshing={payday.isRefetching} onRefresh={refresh}>
        <View style={{ gap: 2 }}>
          <Text variant="small" tone="muted">
            {`${t("stepOf", { current: position, total: steps.length })} · ${formatDate(row.date, locale)}`}
          </Text>
          <Text variant="title">{current === 2 ? t("headline") : title}</Text>
        </View>

        <Stepper steps={steps} current={current} onSelect={setStep} />

        {current === 2 ? (
          <AllocationStep
            // Le righe salvate tornano con id nuovi: il passo riparte da quelle.
            key={`${row.amountCents}:${row.allocations.map((line) => line.id).join(",")}`}
            payday={row}
            envelopes={envelopes.data}
            accounts={accounts.data}
            locale={locale}
            templateName={templateName}
            saved={saved}
            onSaved={setSaved}
            onNext={() => setStep(3)}
          />
        ) : current === 3 ? (
          <>
            <TransfersStep
              payday={row}
              envelopes={envelopes.data}
              locale={locale}
              onBack={() => setStep(2)}
              onNext={last === 4 ? () => setStep(4) : undefined}
            />
            {last === 3 ? <CloseCard payday={row} locale={locale} /> : null}
          </>
        ) : (
          <>
            {/* Il viewer non aggiorna i saldi: vede solo lo stato della chiusura, come sul sito. */}
            {me.canWrite ? (
              <>
                <Text variant="small" tone="secondary">
                  {t("balancesStep")}
                </Text>
                <BalancesPanel accounts={accounts.data} locale={locale} today={now} />
              </>
            ) : null}
            <CloseCard payday={row} locale={locale} />
            <Button title={tCommon("back")} variant="ghost" onPress={() => setStep(3)} />
          </>
        )}
      </Screen>
    </>
  );
}

// ---------------------------------------------------------------------------
// Passi
// ---------------------------------------------------------------------------

function Stepper({
  steps,
  current,
  onSelect,
}: {
  steps: number[];
  current: number;
  onSelect: (step: number) => void;
}) {
  const t = useTranslations("payday");
  const palette = usePalette();
  return (
    <View style={{ flexDirection: "row", gap: space.sm }}>
      {steps.map((number, index) => {
        const done = number < current;
        const active = number === current;
        return (
          <Pressable
            key={number}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(number)}
            style={{
              flex: 1,
              gap: 6,
              padding: space.md,
              borderRadius: radius.card,
              borderWidth: 2,
              borderColor: active ? palette.accent : "transparent",
              backgroundColor: active ? palette.surface1 : done ? palette.goodSoft : palette.surface2,
            }}
          >
            <View
              style={{
                width: 26,
                height: 26,
                borderRadius: 13,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: active ? palette.accent : done ? palette.good : palette.surface1,
              }}
            >
              {done ? (
                <Icon name="checkmark" size={12} color={palette.onAccent} fallback="✓" />
              ) : (
                <Text variant="caption" tone={active ? "onAccent" : "muted"} style={{ fontWeight: "700" }}>
                  {index + 1}
                </Text>
              )}
            </View>
            <View>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {t("stepLabel", { number: index + 1 })}
              </Text>
              <Text variant="small" numberOfLines={1} style={{ fontWeight: "600" }}>
                {t(`step${number as 2 | 3 | 4}`)}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Passo 2 — ripartizione
// ---------------------------------------------------------------------------

function AllocationStep({
  payday,
  envelopes,
  accounts,
  locale,
  templateName,
  saved,
  onSaved: setSaved,
  onNext,
}: {
  payday: PaydayRow;
  envelopes: EnvelopeRow[];
  accounts: AccountWithBalance[];
  locale: string;
  templateName: string | null;
  saved: boolean;
  onSaved: (saved: boolean) => void;
  onNext: () => void;
}) {
  const t = useTranslations("payday");
  const tCommon = useTranslations("common");
  const message = useErrorMessage();
  const palette = usePalette();
  const currency = payday.currency;
  const { canWrite } = useMe();
  // Chiusa, o per un viewer, la ripartizione si guarda soltanto. Come sul sito.
  const closed = payday.closedAt !== null || !canWrite;

  const [lines, setLines] = useState<Line[]>(() =>
    payday.allocations.map((line) => ({
      ...line,
      amountText: plainAmount(line.plannedCents, currency, locale),
      percentText: String(line.percentBps / 100),
    })),
  );
  const [amountText, setAmountText] = useState(plainAmount(payday.amountCents, currency, locale));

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

  // L'importo si corregge qui: la riga "resto" si ricalcola a ogni tasto.
  const parsedAmount = parseAmountToCents(amountText, currency);
  const incomeCents = parsedAmount !== null && parsedAmount > 0 ? parsedAmount : payday.amountCents;
  const plan = useMemo(() => computeAllocation(incomeCents, toInputs(lines)), [incomeCents, lines]);
  const unassigned = plan.unassignedCents;

  function update(lineId: string, patch: Partial<Line>) {
    setSaved(false);
    setLines((rows) => rows.map((row) => (row.id === lineId ? { ...row, ...patch } : row)));
  }

  function addLine() {
    setSaved(false);
    setLines((rows) => [
      ...rows,
      {
        id: Crypto.randomUUID(),
        label: "",
        kind: "fixed",
        envelopeId: envelopes[0]?.id ?? null,
        // Da quale conto partono i soldi: lo sceglie l'app.
        sourceAccountId: null,
        plannedCents: 0,
        actualCents: null,
        done: false,
        percentBps: 0,
        percentBasis: "gross",
        priority: rows.length + 1,
        amountText: "",
        percentText: "0",
      },
    ]);
  }

  const save = useAction(() =>
    api.put(`/payday/${encodeURIComponent(payday.id)}/allocations`, {
      amount: closed ? null : parsedAmount,
      lines: toInputs(lines).map((line) => ({ ...line, label: line.label.trim().slice(0, 80) })),
    }),
  );

  async function submit(next: boolean) {
    if (!closed && (parsedAmount === null || parsedAmount <= 0)) {
      Alert.alert(t("invalidAmount"));
      return;
    }
    try {
      await save.mutateAsync(undefined);
      setSaved(true);
      if (next) onNext();
    } catch (error) {
      Alert.alert(error instanceof ApiError && error.status !== 0 ? t("saveFailed") : message(error));
    }
  }

  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <Text variant="subheading" style={{ flex: 1 }}>
          {templateName ? t("templateTitle", { name: templateName }) : t("linesTitle")}
        </Text>
        {closed ? null : (
          <Button title={`+ ${t("addLine")}`} variant="secondary" size="sm" onPress={addLine} />
        )}
      </View>

      {lines.length === 0 ? (
        <Card>
          <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
            {t("noLines")}
          </Text>
        </Card>
      ) : null}

      {lines.map((line) => {
        const planned = plan.lines.find((row) => row.id === line.id)?.plannedCents ?? line.plannedCents;
        const envelope = line.envelopeId ? envelopeById.get(line.envelopeId) : undefined;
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
                  placeholder={t("lineLabelPlaceholder")}
                  accessibilityLabel={t("lineLabel")}
                  maxLength={80}
                  editable={!closed}
                  style={{ fontWeight: "600" }}
                />
              </View>
              {closed ? null : (
                <Button
                  title={tCommon("delete")}
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    setSaved(false);
                    setLines((rows) => rows.filter((row) => row.id !== line.id));
                  }}
                />
              )}
            </View>

            <Picker
              label={t("lineDestination")}
              value={line.envelopeId}
              options={envelopeOptions}
              placeholder={t("chooseEnvelope")}
              disabled={closed}
              onChange={(envelopeId) => update(line.id, { envelopeId })}
            />

            <ChipRow>
              {(["fixed", "percent", "remainder"] as const).map((kind) => (
                <Chip
                  key={kind}
                  label={t(`kindsLine.${kind}`)}
                  selected={line.kind === kind}
                  onPress={() => (closed ? undefined : update(line.id, { kind }))}
                />
              ))}
            </ChipRow>

            {line.kind === "percent" ? (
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
                    accessibilityLabel={t("percent")}
                    editable={!closed}
                  />
                </View>
                <Text tone="muted">%</Text>
                <Money cents={planned} currency={currency} locale={locale} compact />
              </View>
            ) : line.kind === "remainder" ? (
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text variant="small" tone="secondary">
                  {tCommon("amount")}
                </Text>
                <Money cents={planned} currency={currency} locale={locale} compact tone="good" />
              </View>
            ) : (
              <Field
                value={line.amountText}
                onChangeText={(text) =>
                  update(line.id, {
                    amountText: text,
                    plannedCents: parseAmountToCents(text, currency) ?? 0,
                  })
                }
                placeholder="0,00"
                keyboardType="decimal-pad"
                accessibilityLabel={tCommon("amount")}
                editable={!closed}
              />
            )}
          </Card>
        );
      })}

      <Card>
        <Field
          label={t("income")}
          value={amountText}
          onChangeText={(text) => {
            setSaved(false);
            setAmountText(text);
          }}
          keyboardType="decimal-pad"
          editable={!closed}
          hint={closed ? undefined : t("amountChangeHint")}
          error={parsedAmount === null || parsedAmount <= 0 ? t("invalidAmount") : null}
        />
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text variant="small" tone="secondary">
            {t("assigned")}
          </Text>
          <Money cents={plan.assignedCents} currency={currency} locale={locale} compact variant="small" />
        </View>
        <Divider />
        <View style={{ alignItems: "center", gap: space.xs }}>
          <Text variant="small" tone="secondary">
            {t("unassigned")}
          </Text>
          <Money
            cents={unassigned}
            currency={currency}
            locale={locale}
            compact
            variant="title"
            tone={unassigned === 0 ? "good" : "critical"}
          />
          {unassigned === 0 ? (
            <Badge label={t("everyEuroPlaced")} tone="good" />
          ) : (
            <Text variant="caption" tone="critical">
              {unassigned > 0 ? t("stillToAssign") : t("overAssigned")}
            </Text>
          )}
        </View>

        {saved ? (
          <Text variant="small" tone="good" style={{ fontWeight: "600", textAlign: "center" }}>
            {tCommon("saved")}
          </Text>
        ) : null}

        {closed ? (
          <Button title={t("goToTransfers")} onPress={onNext} />
        ) : (
          <>
            <Button
              title={save.isPending ? tCommon("saving") : t("goToTransfers")}
              loading={save.isPending}
              onPress={() => void submit(true)}
            />
            <Button
              title={tCommon("save")}
              variant="ghost"
              disabled={save.isPending}
              onPress={() => void submit(false)}
            />
          </>
        )}
      </Card>

      <TransferSummary
        payday={payday}
        plan={plan}
        envelopes={envelopes}
        accounts={accounts}
        locale={locale}
      />

      {closed ? null : <DeleteIncome paydayId={payday.id} color={palette.critical} />}
    </>
  );
}

function DeleteIncome({ paydayId, color }: { paydayId: string; color: string }) {
  const t = useTranslations("payday");
  const tCommon = useTranslations("common");
  const message = useErrorMessage();
  const remove = useAction(() => api.delete(`/payday/${encodeURIComponent(paydayId)}`));

  function confirm() {
    Alert.alert(t("deleteIncome"), tCommon("deleteQuestion"), [
      { text: tCommon("cancel"), style: "cancel" },
      {
        text: tCommon("delete"),
        style: "destructive",
        onPress: async () => {
          try {
            await remove.mutateAsync(undefined);
            router.dismissTo("/payday" as Href);
          } catch (error) {
            Alert.alert(message(error));
          }
        },
      },
    ]);
  }

  return (
    <Pressable onPress={confirm} disabled={remove.isPending} style={{ alignSelf: "center", padding: space.sm }}>
      <Text variant="small" style={{ color, fontWeight: "600" }}>
        {t("deleteIncome")}
      </Text>
    </Pressable>
  );
}

/**
 * Bonifici aggregati per conto: quello che conta per fare i bonifici non e
 * la riga del budget ma quanto va spostato da una banca all'altra.
 */
function TransferSummary({
  payday,
  plan,
  envelopes,
  accounts,
  locale,
}: {
  payday: PaydayRow;
  plan: ReturnType<typeof computeAllocation>;
  envelopes: EnvelopeRow[];
  accounts: AccountWithBalance[];
  locale: string;
}) {
  const t = useTranslations("payday");
  const envelopeById = new Map(envelopes.map((envelope) => [envelope.id, envelope]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const accountName = new Map(accounts.map((account) => [account.id, account.name]));
  for (const envelope of envelopes) {
    if (!accountName.has(envelope.accountId)) accountName.set(envelope.accountId, envelope.accountName);
  }
  // Dove stanno davvero i soldi: il Principale e i Pocket virtuali di un conto
  // collegato sono il conto stesso, verso di loro non c'e bonifico da fare.
  const home = (accountId: string) => {
    const account = accountById.get(accountId);
    return account?.parentId && (account.isDefault || account.virtual) ? account.parentId : accountId;
  };

  const groups = new Map<string, number>();
  for (const line of plan.lines) {
    if (!line.envelopeId || line.plannedCents === 0) continue;
    const envelope = envelopeById.get(line.envelopeId);
    if (!envelope) continue;
    const key = home(envelope.accountId);
    groups.set(key, (groups.get(key) ?? 0) + line.plannedCents);
  }
  if (groups.size === 0) return null;
  const source = payday.accountId ? home(payday.accountId) : null;

  return (
    <Card tone="accent">
      <Text variant="subheading">{t("transfersToDo")}</Text>
      {[...groups.entries()].map(([accountId, amount]) => (
        <View key={accountId} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <Text variant="small" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
            {source && accountId === source
              ? t("staysOn", { account: accountName.get(accountId) ?? "" })
              : `${source ? `${accountName.get(source) ?? "?"} → ` : ""}${accountName.get(accountId) ?? ""}`}
          </Text>
          <Money cents={amount} currency={payday.currency} locale={locale} compact variant="small" />
        </View>
      ))}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Passo 3 — bonifici
// ---------------------------------------------------------------------------

function TransfersStep({
  payday,
  envelopes,
  locale,
  onBack,
  onNext,
}: {
  payday: PaydayRow;
  envelopes: EnvelopeRow[];
  locale: string;
  onBack: () => void;
  /** Assente quando Saldi non serve: la chiusura sta sotto la checklist. */
  onNext?: () => void;
}) {
  const t = useTranslations("payday");
  const message = useErrorMessage();
  const palette = usePalette();
  const { canWrite } = useMe();
  const envelopeById = new Map(envelopes.map((envelope) => [envelope.id, envelope]));
  const lines = payday.allocations.filter((line) => line.plannedCents !== 0);
  const pending = lines.filter((line) => !line.done).length;

  const toggle = useAction((input: { allocationId: string; done: boolean }) =>
    api.post(`/payday/allocations/${encodeURIComponent(input.allocationId)}/done`, {
      done: input.done,
      actualCents: null,
    }),
  );
  const markAll = useAction((done: boolean) =>
    api.post(`/payday/${encodeURIComponent(payday.id)}/done-all`, { done }),
  );

  const run = (promise: Promise<unknown>) =>
    promise.catch((error: unknown) => Alert.alert(message(error)));

  return (
    <>
      <Card>
        <View style={{ gap: 2 }}>
          <Text variant="subheading">{t("checklist")}</Text>
          <Text variant="small" tone="secondary">
            {t("checklistHelp")}
          </Text>
        </View>
        {canWrite ? (
          <Button
            title={pending > 0 ? t("markAllDone") : t("unmarkAll")}
            variant="secondary"
            size="sm"
            loading={markAll.isPending}
            onPress={() => void run(markAll.mutateAsync(pending > 0))}
            style={{ alignSelf: "flex-start" }}
          />
        ) : null}

        <View>
          {lines.map((line, index) => {
            const envelope = line.envelopeId ? envelopeById.get(line.envelopeId) : undefined;
            const busy = toggle.isPending && toggle.variables?.allocationId === line.id;
            return (
              <View key={line.id}>
                {index > 0 ? <Divider /> : null}
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: line.done, busy, disabled: !canWrite }}
                  accessibilityLabel={line.done ? t("markUndone") : t("markDone")}
                  // Il viewer vede le spunte ma non le cambia.
                  disabled={busy || !canWrite}
                  onPress={() => void run(toggle.mutateAsync({ allocationId: line.id, done: !line.done }))}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: space.md,
                    paddingVertical: space.md,
                    opacity: pressed || busy ? 0.6 : 1,
                  })}
                >
                  <View
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 13,
                      borderWidth: 2,
                      alignItems: "center",
                      justifyContent: "center",
                      borderColor: line.done ? palette.good : palette.borderStrong,
                      backgroundColor: line.done ? palette.good : "transparent",
                    }}
                  >
                    {line.done ? <Icon name="checkmark" size={12} color={palette.onAccent} fallback="✓" /> : null}
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text numberOfLines={1} style={{ fontWeight: "600" }}>
                      {line.label}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {envelope
                        ? envelope.name === envelope.mainAccountName
                          ? envelope.name
                          : `${envelope.mainAccountName} · ${envelope.name}`
                        : t("noEnvelope")}
                    </Text>
                  </View>
                  <Money cents={line.plannedCents} currency={payday.currency} locale={locale} compact />
                </Pressable>
              </View>
            );
          })}
        </View>
      </Card>

      <Card>
        <Text variant="small" tone="secondary">
          {t("transfersDone")}
        </Text>
        <Text variant="title" numeric>
          {`${payday.allocations.filter((line) => line.done).length} / ${lines.length}`}
        </Text>
        {onNext ? <Button title={t("goToBalances")} onPress={onNext} /> : null}
        <Button title={t("backToAllocation")} variant="secondary" onPress={onBack} />
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------
// Chiusura
// ---------------------------------------------------------------------------

function CloseCard({ payday, locale }: { payday: PaydayRow; locale: string }) {
  const t = useTranslations("payday");
  const message = useErrorMessage();
  // Il viewer vede lo stato, senza chiudere ne riaprire.
  const { canWrite } = useMe();
  const [failure, setFailure] = useState<string | null>(null);
  const blocked = payday.allocations.filter((line) => line.plannedCents !== 0 && !line.done).length;

  const close = useAction(() => api.post(`/payday/${encodeURIComponent(payday.id)}/close`));
  const reopen = useAction(() => api.post(`/payday/${encodeURIComponent(payday.id)}/reopen`));

  async function submit() {
    setFailure(null);
    try {
      // L'API chiude e scrive anche lo snapshot del patrimonio.
      await close.mutateAsync(undefined);
    } catch (error) {
      if (error instanceof ApiError && error.code === "cannotClose") {
        setFailure(
          error.body.reason === "unassigned"
            ? t("mustBeZero")
            : t("reasonNotDone", { count: Number(error.body.detail?.pendingLines ?? blocked) }),
        );
      } else {
        setFailure(message(error));
      }
    }
  }

  if (payday.closedAt) {
    return (
      <Card>
        <Badge label={t("closed")} tone="good" />
        <Text variant="small" tone="secondary">
          {t("closedDesc")}
        </Text>
        {canWrite ? (
          <Button
            title={t("reopen")}
            variant="secondary"
            loading={reopen.isPending}
            onPress={() => void reopen.mutateAsync(undefined).catch((error: unknown) => Alert.alert(message(error)))}
          />
        ) : null}
      </Card>
    );
  }

  return (
    <Card>
      <Text variant="small" tone="secondary">
        {t("unassigned")}
      </Text>
      <Money
        cents={payday.plan.unassignedCents}
        currency={payday.currency}
        locale={locale}
        compact
        variant="title"
        tone={payday.plan.unassignedCents === 0 ? "good" : "critical"}
      />
      {blocked > 0 ? (
        <Text variant="small" tone="secondary">
          {t("reasonNotDone", { count: blocked })}
        </Text>
      ) : null}
      {failure ? (
        <Text variant="small" tone="critical" style={{ fontWeight: "600" }}>
          {failure}
        </Text>
      ) : null}
      {canWrite ? (
        <Button
          title={close.isPending ? t("closing") : t("close")}
          loading={close.isPending}
          disabled={!payday.canClose}
          onPress={() => void submit()}
        />
      ) : null}
      {canWrite && !payday.canClose ? (
        <Text variant="caption" tone="muted" style={{ textAlign: "center" }}>
          {t("closeBlocked")}
        </Text>
      ) : null}
    </Card>
  );
}
