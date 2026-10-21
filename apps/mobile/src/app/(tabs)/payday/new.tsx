/**
 * Nuova entrata da ripartire, come il primo passo del sito: quanto e
 * arrivato, quando, su che conto e con quale modello. Il modello segue il
 * tipo di entrata finche l'utente non lo sceglie a mano.
 *
 * `?transaction=<id>` parte da un movimento in entrata (gia ripartito porta
 * alla sua ripartizione), `?pocket=<id>` dal saldo accumulato in un Pocket.
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { Redirect, router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { parseAmountToCents, toMajor } from "@pocketly/domain/money";
import { isIsoDate, today } from "@pocketly/domain/date";
import { guessIncomeKind, INCOME_KINDS, type IncomeKind } from "@pocketly/domain/income";
import {
  useAccounts,
  useAction,
  useTemplates,
  useTransaction,
  type AccountWithBalance,
  type TemplateSummary,
} from "@/data/queries";
import { api, ApiError } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import { Picker } from "@/components/picker";
import { DateField } from "@/components/date-field";
import {
  Button,
  Card,
  Chip,
  ChipRow,
  ErrorView,
  Field,
  Loading,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

type Prefill = {
  amount: string;
  date: string;
  accountId: string | null;
  kind: IncomeKind;
  note: string;
  transactionId: string | null;
};

/** Importo modificabile: numero semplice, senza simbolo di valuta. */
function plainAmount(cents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(toMajor(cents, currency));
}

export default function NewPaydayScreen() {
  const { transaction: transactionId, pocket } = useLocalSearchParams<{
    transaction?: string;
    pocket?: string;
  }>();
  const t = useTranslations("payday");
  const me = useMe();
  const now = today(me.household.timezone);

  const templates = useTemplates();
  const accounts = useAccounts();
  const transaction = useTransaction(transactionId ?? null);
  const waitTransaction = Boolean(transactionId) && !transaction.data && !transaction.error;

  const header = <Stack.Screen options={{ title: t("start"), headerLargeTitleEnabled: false }} />;

  const error = templates.error ?? accounts.error;
  if (error && !(templates.data && accounts.data)) {
    return (
      <>
        {header}
        <ErrorView error={error} />
      </>
    );
  }
  if (!templates.data || !accounts.data || waitTransaction) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }

  const row = transactionId ? transaction.data : undefined;
  // Un movimento gia ripartito porta alla sua ripartizione, non a un doppione.
  if (row?.incomeEventId) return <Redirect href={`/payday/${row.incomeEventId}` as Href} />;

  const pocketRow = pocket ? accounts.data.find((account) => account.id === pocket) : undefined;
  let prefill: Prefill | undefined;
  if (row && row.amount > 0) {
    prefill = {
      amount: plainAmount(row.amount, row.currency, me.locale),
      date: row.date,
      accountId: row.accountId,
      kind: guessIncomeKind(row.categoryName),
      note: row.description.slice(0, 200),
      transactionId: row.id,
    };
  } else if (pocketRow && pocketRow.balanceCents > 0) {
    prefill = {
      amount: plainAmount(pocketRow.balanceCents, pocketRow.currency, me.locale),
      date: now,
      accountId: pocketRow.id,
      kind: "other",
      note: t("fromPocketNote", { name: pocketRow.name }),
      transactionId: null,
    };
  }

  return (
    <>
      {header}
      <StartForm
        // Cambiando origine il modulo riparte dai nuovi valori.
        key={transactionId ?? pocket ?? "new"}
        today={now}
        currency={me.currency}
        prefill={prefill}
        templates={templates.data}
        accounts={accounts.data}
      />
    </>
  );
}

function StartForm({
  today: now,
  currency,
  prefill,
  templates,
  accounts,
}: {
  today: string;
  currency: string;
  prefill?: Prefill;
  templates: TemplateSummary[];
  accounts: AccountWithBalance[];
}) {
  const t = useTranslations("payday");
  const tCommon = useTranslations("common");
  const tErrors = useTranslations("errors");
  const message = useErrorMessage();

  const templateFor = (kind: IncomeKind) =>
    templates.find((template) => template.incomeKind === kind) ??
    templates.find((template) => template.isDefault) ??
    null;

  const startKind = prefill?.kind ?? "salary";
  const [amount, setAmount] = useState(prefill?.amount ?? "");
  const [date, setDate] = useState(prefill?.date ?? now);
  const [kind, setKind] = useState<IncomeKind>(startKind);
  const [accountId, setAccountId] = useState<string | null>(prefill?.accountId ?? null);
  // "none" e una scelta esplicita: righe libere, nessun modello automatico.
  const [templateId, setTemplateId] = useState(templateFor(startKind)?.id ?? "none");
  const [touchedTemplate, setTouchedTemplate] = useState(false);
  const [amountError, setAmountError] = useState(false);

  const suggested = templateFor(kind);
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const mainName = (account: AccountWithBalance) =>
    account.parentId ? (byId.get(account.parentId)?.name ?? account.name) : account.name;

  const start = useAction((input: { cents: number; quick: boolean }) =>
    api.post<{ id: string; closed: boolean }>("/payday", {
      date,
      amount: input.cents,
      currency,
      kind,
      accountId,
      templateId: templateId === "none" ? null : templateId,
      transactionId: prefill?.transactionId ?? null,
      skipTemplate: templateId === "none",
      note: prefill?.note || null,
      quick: input.quick,
    }),
  );

  async function submit(quick: boolean) {
    const cents = parseAmountToCents(amount, currency);
    if (cents === null || cents <= 0) {
      setAmountError(true);
      return;
    }
    setAmountError(false);
    if (!isIsoDate(date)) {
      Alert.alert(tErrors("validation"));
      return;
    }
    try {
      const outcome = await start.mutateAsync({ cents, quick });
      // Una rapida andata a buon fine torna alla lista; se il modello non
      // copre tutto l'importo si apre il wizard, dove si vede cosa manca.
      if (outcome.closed) router.dismissTo(`/payday?split=${outcome.id}` as Href);
      else router.replace(`/payday/${outcome.id}` as Href);
    } catch (error) {
      Alert.alert(
        error instanceof ApiError && error.code === "alreadySplit"
          ? t("alreadySplit")
          : error instanceof ApiError && error.status !== 0
            ? t("startFailed")
            : message(error),
      );
    }
  }

  return (
    <Screen>
      <Text tone="secondary">{t("step1Desc")}</Text>

      <Card>
        <Field
          label={t("incomeAmount")}
          value={amount}
          onChangeText={setAmount}
          placeholder="0,00"
          keyboardType="decimal-pad"
          autoFocus={!prefill}
          error={amountError ? t("invalidAmount") : null}
        />
        <DateField label={t("incomeDate")} value={date} onChange={setDate} />
      </Card>

      <Card>
        <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
          {t("incomeKind")}
        </Text>
        <ChipRow>
          {INCOME_KINDS.map((value) => (
            <Chip
              key={value}
              label={t(`kinds.${value}`)}
              selected={kind === value}
              onPress={() => {
                setKind(value);
                if (!touchedTemplate) setTemplateId(templateFor(value)?.id ?? "none");
              }}
            />
          ))}
        </ChipRow>

        <Picker
          label={t("incomeAccount")}
          value={accountId}
          allowNone
          noneLabel={tCommon("none")}
          options={accounts.map((account) => ({
            value: account.id,
            label: account.name,
            group: mainName(account),
          }))}
          onChange={setAccountId}
        />

        <View style={{ gap: 6 }}>
          <Picker
            label={t("template")}
            value={templateId}
            options={[
              { value: "none", label: t("templateNone") },
              ...templates.map((template) => ({
                value: template.id,
                label: `${template.name} (${template.lineCount})`,
              })),
            ]}
            onChange={(value) => {
              setTouchedTemplate(true);
              setTemplateId(value ?? "none");
            }}
          />
          <Text variant="caption" tone="muted">
            {suggested
              ? t("templateSuggestedHint", { name: suggested.name })
              : t("templateMissingHint")}
          </Text>
        </View>
      </Card>

      <View style={{ gap: space.sm }}>
        <Button
          title={start.isPending ? tCommon("saving") : t("start")}
          loading={start.isPending && !start.variables?.quick}
          disabled={start.isPending}
          onPress={() => void submit(false)}
        />
        <Button
          title={t("startQuick")}
          variant="secondary"
          loading={start.isPending && Boolean(start.variables?.quick)}
          disabled={start.isPending || templateId === "none"}
          onPress={() => void submit(true)}
        />
        <Text variant="caption" tone="muted">
          {t("startQuickHelp")}
        </Text>
      </View>
    </Screen>
  );
}
