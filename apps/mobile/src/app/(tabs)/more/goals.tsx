/**
 * Obiettivi e investimenti, come la pagina del sito: schede degli obiettivi
 * con l'avanzamento (somma dei saldi dei conti collegati), conti di
 * investimento con versato e valore, ultimi versamenti e registrazione di uno
 * nuovo. Creazione e modifica di un obiettivo stanno in `goal.tsx`.
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { router, Stack, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { formatMoney, parseAmountToCents } from "@pocketly/domain/money";
import { formatDate, today } from "@pocketly/domain/date";
import {
  useAction,
  useGoals,
  useInvestments,
  useRefreshAll,
  type GoalWithProgress,
  type InvestmentAccount,
} from "@/data/queries";
import { api } from "@/lib/api";
import { useMe } from "@/lib/session";
import { pocketTone, space } from "@/lib/theme";
import {
  Button,
  Card,
  Chip,
  ChipRow,
  Divider,
  Empty,
  ErrorView,
  Field,
  ListRow,
  Loading,
  Progress,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";
import { Picker } from "@/components/picker";
import { DateField } from "@/components/date-field";

export default function GoalsScreen() {
  const t = useTranslations("goals");
  const tInv = useTranslations("investments");
  const me = useMe();
  const { locale } = me;
  const refresh = useRefreshAll();
  const goals = useGoals();
  const investments = useInvestments();

  const failed = (!goals.data && goals.error) || (!investments.data && investments.error);
  if (failed) return <ErrorView error={failed} onRetry={refresh} />;
  if (!goals.data || !investments.data) return <Loading />;

  const active = goals.data.filter((goal) => goal.status !== "archived");
  const contributions = investments.data
    .flatMap((investment) =>
      investment.contributions.map((row) => ({ ...row, account: investment.account.name })),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);

  return (
    <>
      <Stack.Screen options={{ title: t("title"), headerLargeTitleEnabled: false }} />
      <Screen refreshing={goals.isRefetching} onRefresh={refresh}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <Text variant="eyebrow" tone="muted" style={{ flex: 1 }}>
            {t("activeCount", { count: active.filter((goal) => goal.status === "active").length })}
          </Text>
          {me.canWrite ? (
            <Button
              title={`+ ${t("new")}`}
              size="sm"
              onPress={() => router.push("/more/goal" as Href)}
            />
          ) : null}
        </View>

        {active.length === 0 ? (
          <Empty title={t("empty")} description={t("emptyDesc")} />
        ) : (
          active.map((goal) => (
            <GoalCard key={goal.id} goal={goal} locale={locale} canWrite={me.canWrite} />
          ))
        )}

        <Card style={{ gap: 0 }}>
          <Text variant="heading">{tInv("title")}</Text>
          <Text variant="caption" tone="muted">
            {tInv("phase3Note")}
          </Text>
          {investments.data.length === 0 ? (
            <Text variant="small" tone="muted" style={{ paddingTop: space.sm }}>
              {tInv("empty")}
            </Text>
          ) : (
            investments.data.map((investment, index) => (
              <View key={investment.account.id}>
                {index > 0 ? <Divider /> : null}
                <InvestmentRow investment={investment} locale={locale} />
              </View>
            ))
          )}
        </Card>

        <Card tone="accent">
          <Text variant="heading">{tInv("lastContributions")}</Text>
          {contributions.length === 0 ? (
            <Text variant="small" tone="secondary">
              {tInv("contributionsEmpty")}
            </Text>
          ) : (
            contributions.map((row) => (
              <View
                key={row.id}
                style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}
              >
                <Text variant="small" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
                  {formatDate(row.date, locale)} · {row.account}
                </Text>
                <Text variant="small" numeric style={{ fontWeight: "700" }}>
                  {formatMoney(row.kind === "withdrawal" ? -row.amount : row.amount, row.currency, locale, {
                    compact: true,
                  })}
                </Text>
              </View>
            ))
          )}
          {me.canWrite && investments.data.length > 0 ? (
            <ContributionForm investments={investments.data} timeZone={me.household.timezone} />
          ) : null}
        </Card>
      </Screen>
    </>
  );
}

function GoalCard({
  goal,
  locale,
  canWrite,
}: {
  goal: GoalWithProgress;
  locale: string;
  canWrite: boolean;
}) {
  const t = useTranslations("goals");
  const tone = pocketTone(goal.id);
  const noTarget = goal.targetCents === 0;
  const money = (cents: number) => formatMoney(cents, goal.currency, locale, { compact: true });
  const status = noTarget
    ? t("toSetUp")
    : goal.progress.reached
      ? t("reached")
      : goal.progress.overdue
        ? t("overdue")
        : goal.deadline
          ? t("inProgress")
          : t("noDeadline");

  return (
    <Card
      tone="soft"
      style={{ backgroundColor: tone.bg }}
      onPress={canWrite ? () => router.push(`/more/goal?id=${goal.id}` as Href) : undefined}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.md }}>
        <Text variant="subheading" style={{ flex: 1, color: tone.ink }}>
          {goal.name}
        </Text>
        <View style={{ backgroundColor: "rgba(255,255,255,0.7)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
          <Text variant="caption" style={{ color: tone.ink, fontWeight: "700" }}>
            {status}
          </Text>
        </View>
      </View>

      {noTarget ? (
        <>
          <Text variant="title" numeric style={{ color: tone.ink }}>
            {money(goal.progress.currentCents)}
          </Text>
          <Text variant="small" style={{ color: tone.ink, opacity: 0.8 }}>
            {goal.accountNames.length > 0
              ? t("accumulatedOn", { accounts: goal.accountNames.join(", ") })
              : t("noLinkedAccounts")}
          </Text>
          <Text variant="small" style={{ color: tone.ink }}>
            {t("setTargetHint")}
          </Text>
        </>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: space.sm, flexWrap: "wrap" }}>
            <Text variant="title" numeric style={{ color: tone.ink }}>
              {money(goal.progress.currentCents)}
            </Text>
            <Text variant="small" style={{ color: tone.ink, opacity: 0.8 }}>
              {t("ofTarget", { amount: money(goal.targetCents) })}
            </Text>
          </View>
          <Progress
            ratio={goal.progress.ratio}
            tone={goal.progress.reached ? "good" : goal.progress.overdue ? "critical" : "accent"}
          />
          <View style={{ gap: 4 }}>
            <Line label={t("remaining")} value={money(goal.progress.remainingCents)} color={tone.ink} />
            {goal.progress.perMonthCents !== null ? (
              <Line label={t("perMonth")} value={money(goal.progress.perMonthCents)} color={tone.ink} />
            ) : null}
            {goal.deadline ? (
              <Line label={t("deadline")} value={formatDate(goal.deadline, locale)} color={tone.ink} />
            ) : null}
          </View>
        </>
      )}

      {canWrite ? (
        <Text variant="small" style={{ color: tone.ink, fontWeight: "700", textDecorationLine: "underline" }}>
          {t("edit")}
        </Text>
      ) : null}
    </Card>
  );
}

function Line({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
      <Text variant="small" style={{ color, opacity: 0.8 }}>
        {label}
      </Text>
      <Text variant="small" numeric style={{ color, fontWeight: "700" }}>
        {value}
      </Text>
    </View>
  );
}

function InvestmentRow({ investment, locale }: { investment: InvestmentAccount; locale: string }) {
  const tInv = useTranslations("investments");
  const { account, summary } = investment;
  const money = (cents: number) => formatMoney(cents, account.currency, locale, { compact: true });
  const ratio =
    summary.returnRatio === null || summary.gainCents === 0
      ? "—"
      : new Intl.NumberFormat(locale, {
          style: "percent",
          maximumFractionDigits: 1,
          signDisplay: "exceptZero",
        }).format(summary.returnRatio);
  return (
    <ListRow
      title={account.name}
      subtitle={`${tInv(`categories.${account.category}`)} · ${tInv("invested")} ${money(summary.investedCents)}`}
      right={
        <View style={{ alignItems: "flex-end", gap: 2 }}>
          <Text numeric style={{ fontWeight: "700" }}>
            {money(summary.valueCents)}
          </Text>
          <Text
            variant="caption"
            numeric
            tone={summary.gainCents > 0 ? "good" : summary.gainCents < 0 ? "critical" : "muted"}
            style={{ fontWeight: "600" }}
          >
            {ratio}
          </Text>
        </View>
      }
    />
  );
}

/** Registro di PAC e buoni: versamenti e rimborsi, a mano. */
function ContributionForm({
  investments,
  timeZone,
}: {
  investments: InvestmentAccount[];
  timeZone: string;
}) {
  const tInv = useTranslations("investments");
  const tCommon = useTranslations("common");
  const tBalances = useTranslations("balances");
  const message = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [accountId, setAccountId] = useState(investments[0]?.account.id ?? "");
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState(false);
  const [date, setDate] = useState(today(timeZone));
  const [kind, setKind] = useState<"deposit" | "withdrawal">("deposit");

  const currency = investments.find((row) => row.account.id === accountId)?.account.currency ?? "EUR";
  const add = useAction((amountCents: number) =>
    api.post<{ id: string }>("/investments/contributions", {
      accountId,
      date,
      amountCents,
      kind,
      note: null,
    }),
  );

  async function submit() {
    const cents = parseAmountToCents(amount, currency);
    if (!accountId || cents === null || cents <= 0) {
      setAmountError(true);
      return;
    }
    setAmountError(false);
    try {
      await add.mutateAsync(cents);
      setAmount("");
      setOpen(false);
    } catch (error) {
      Alert.alert(message(error));
    }
  }

  if (!open) {
    return (
      <Button
        title={`+ ${tInv("contribution")}`}
        variant="secondary"
        size="sm"
        onPress={() => setOpen(true)}
        style={{ alignSelf: "flex-start" }}
      />
    );
  }

  return (
    <View style={{ gap: space.md }}>
      <Divider />
      <Text variant="subheading">{tInv("addContribution")}</Text>
      <Picker
        label={tInv("account")}
        value={accountId}
        options={investments.map((row) => ({ value: row.account.id, label: row.account.name }))}
        onChange={(value) => value && setAccountId(value)}
      />
      <Field
        label={tCommon("amount")}
        value={amount}
        onChangeText={setAmount}
        placeholder="0,00"
        keyboardType="decimal-pad"
        error={amountError ? tBalances("invalidAmount") : null}
      />
      <DateField label={tCommon("date")} value={date} onChange={setDate} />
      <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
        {tInv("contributionKind")}
      </Text>
      <ChipRow>
        <Chip label={tInv("kinds.deposit")} selected={kind === "deposit"} onPress={() => setKind("deposit")} />
        <Chip
          label={tInv("kinds.withdrawal")}
          selected={kind === "withdrawal"}
          onPress={() => setKind("withdrawal")}
        />
      </ChipRow>
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button
          title={add.isPending ? tCommon("saving") : tCommon("save")}
          loading={add.isPending}
          onPress={() => void submit()}
          style={{ flex: 1 }}
        />
        <Button title={tCommon("cancel")} variant="ghost" onPress={() => setOpen(false)} />
      </View>
    </View>
  );
}
