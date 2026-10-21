/**
 * Home: saluto, "Da fare", patrimonio, ripartizione in corso, Pocket e
 * obiettivi. Le stesse letture della panoramica del sito.
 */
import { ScrollView, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { ACCOUNT_CATEGORIES, buildAccountTree, flattenTree } from "@pocketly/domain/networth";
import { formatMoney } from "@pocketly/domain/money";
import { formatDate, startOfMonth, today } from "@pocketly/domain/date";
import { budgetTotals, overspentEnvelopes, usedRatio } from "@pocketly/domain/budget";
import {
  useAccounts,
  useEnvelopes,
  useGoals,
  useNetWorth,
  useNetWorthHistory,
  useOpenPayday,
  usePreviousSnapshot,
  useRefreshAll,
  useTodo,
  type EnvelopeRow,
} from "@/data/queries";
import { useMe } from "@/lib/session";
import { pocketTone, radius, space, usePalette } from "@/lib/theme";
import {
  Badge,
  Button,
  Card,
  ErrorView,
  Loading,
  Money,
  Notice,
  Progress,
  Screen,
  Text,
} from "@/components/ui";
import { CategoryBar, MonthlyTrend } from "@/components/charts";
import { TodoCard } from "@/components/todo-card";

export default function HomeScreen() {
  const t = useTranslations("dashboard");
  const tNav = useTranslations("nav");
  const me = useMe();
  const { done } = useLocalSearchParams<{ done?: string }>();
  const { currency, locale } = me;
  const now = today(me.household.timezone);

  const todo = useTodo();
  const netWorth = useNetWorth(currency);
  const history = useNetWorthHistory(6);
  const previous = usePreviousSnapshot(startOfMonth(now));
  const accounts = useAccounts();
  const goals = useGoals();
  const payday = useOpenPayday();
  const budgetMonth = startOfMonth(now);
  const envelopes = useEnvelopes(budgetMonth);
  const refresh = useRefreshAll();

  const queries = [todo, netWorth, accounts];
  const failed = queries.find((query) => query.error);
  if (failed && !queries.every((query) => query.data)) {
    return <ErrorView error={failed.error} onRetry={refresh} />;
  }
  if (!todo.data || !netWorth.data || !accounts.data) return <Loading />;

  const items = todo.data;
  const worth = netWorth.data;
  const prev = previous.data ?? null;
  const delta = prev ? worth.totalCents - prev.total : null;
  const pockets = flattenTree(buildAccountTree(accounts.data)).filter(
    (account) => account.parentId && !account.isDefault,
  );
  const activeGoals = (goals.data ?? []).filter((goal) => goal.status === "active").slice(0, 3);
  const slices = ACCOUNT_CATEGORIES.map((category, index) => ({
    key: category,
    label: t(`categories.${category}`),
    value: worth.byCategory[category],
    colorIndex: index,
  })).filter((slice) => slice.value !== 0);

  const monthly = new Map<string, { date: string; total: number }>();
  for (const row of history.data ?? []) {
    monthly.set(startOfMonth(row.date), { date: startOfMonth(row.date), total: row.total });
  }
  const points = [...monthly.values()].slice(-6);
  const firstName = me.user.name.trim().split(/\s+/)[0] ?? me.user.name;
  const refreshing = queries.some((query) => query.isRefetching);

  return (
    <>
      <Stack.Screen options={{ title: tNav("home") }} />
      <Screen refreshing={refreshing} onRefresh={refresh}>
        <View style={{ gap: 4 }}>
          <Text variant="small" tone="muted">
            {formatDate(now, locale, "long")}
          </Text>
          <Text variant="heading">
            {items.length > 0
              ? t("greetingAttention", { name: firstName })
              : t("greetingCalm", { name: firstName })}
          </Text>
        </View>

        {/* Come sul sito: il viewer non trova le scorciatoie di scrittura. */}
        {me.canWrite ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {/* "Saldi" solo se ci sono conti da aggiornare a mano. */}
            {items.some((item) => item.type === "balances") ? (
              <Button
                title={tNav("balances")}
                variant="secondary"
                onPress={() => router.push("/accounts/balances" as Href)}
              />
            ) : null}
            <Button title={t("startPayday")} onPress={() => router.push("/payday/new" as Href)} />
          </View>
        ) : null}

        {worth.missingRates.length > 0 ? (
          <Notice tone="warning">
            {t("missingRates", { currencies: worth.missingRates.join(", ") })}
          </Notice>
        ) : null}

        {done === "categorize" ? <Notice tone="good">{t("categorizeDone")}</Notice> : null}

        <TodoCard items={items} locale={locale} currency={currency} />

        <Card>
          <Text variant="small" tone="secondary">
            {t("netWorth")}
          </Text>
          <Money cents={worth.totalCents} currency={currency} locale={locale} compact variant="title" />
          <Text variant="small" tone="secondary">
            {t("liquidInline", {
              amount: formatMoney(worth.liquidCents, currency, locale, { compact: true }),
            })}
          </Text>
          {delta !== null && prev ? (
            <Badge
              tone={delta >= 0 ? "good" : "critical"}
              label={`${formatMoney(delta, currency, locale, { showSign: true, compact: true })} ${t(
                "sincePrevious",
                { date: formatDate(prev.date, locale) },
              )}`}
            />
          ) : null}
          <CategoryBar slices={slices} currency={currency} locale={locale} emptyLabel={t("noBalances")} />
        </Card>

        <PaydayCard payday={payday.data ?? null} locale={locale} />

        <BudgetCard envelopes={envelopes.data} month={budgetMonth} currency={currency} locale={locale} />

        {pockets.length > 0 ? (
          <View style={{ gap: space.sm }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text variant="heading">{t("yourPockets")}</Text>
              <Button
                title={t("allAccounts")}
                variant="ghost"
                size="sm"
                onPress={() => router.push("/accounts" as Href)}
              />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {pockets.slice(0, 8).map((pocket) => {
                const tone = pocketTone(pocket.id);
                return (
                  <Card
                    key={pocket.id}
                    style={{ backgroundColor: tone.bg, borderColor: "transparent", minWidth: 150, borderRadius: radius.card }}
                    onPress={() => router.push(`/accounts/${pocket.id}` as Href)}
                  >
                    <Text variant="small" style={{ color: tone.ink, fontWeight: "600" }} numberOfLines={1}>
                      {pocket.name}
                    </Text>
                    <Text variant="heading" numeric style={{ color: tone.ink }}>
                      {formatMoney(pocket.balanceCents, pocket.currency, locale, { compact: true })}
                    </Text>
                  </Card>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        <Card>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text variant="heading">{t("goals")}</Text>
            <Button
              title={t("details")}
              variant="ghost"
              size="sm"
              onPress={() => router.push("/more/goals" as Href)}
            />
          </View>
          {activeGoals.length === 0 ? (
            <Text variant="small" tone="muted">
              {t("noGoals")}
            </Text>
          ) : (
            activeGoals.map((goal) => (
              <View key={goal.id} style={{ gap: 6 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
                  <Text style={{ fontWeight: "600", flex: 1 }} numberOfLines={1}>
                    {goal.name}
                  </Text>
                  <Text variant="small" tone="secondary" numeric>
                    {formatMoney(goal.progress.currentCents, goal.currency, locale, { compact: true })}
                    {goal.targetCents > 0
                      ? ` / ${formatMoney(goal.targetCents, goal.currency, locale, { compact: true })}`
                      : ""}
                  </Text>
                </View>
                <Progress
                  ratio={goal.progress.ratio}
                  tone={goal.progress.reached ? "good" : goal.progress.overdue ? "warning" : "accent"}
                />
                <Text variant="caption" tone="muted">
                  {goal.targetCents === 0
                    ? t("goalNoTarget")
                    : goal.progress.perMonthCents !== null && !goal.progress.reached
                      ? t("goalPace", {
                          percent: Math.round(goal.progress.ratio * 100),
                          amount: formatMoney(goal.progress.perMonthCents, goal.currency, locale, {
                            compact: true,
                          }),
                        })
                      : t("goalRemaining", {
                          amount: formatMoney(goal.progress.remainingCents, goal.currency, locale, {
                            compact: true,
                          }),
                        })}
                </Text>
              </View>
            ))
          )}
        </Card>

        <Card>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
            <Text variant="heading">{t("trend")}</Text>
            <Text variant="small" tone="muted">
              {t("lastMonths", { count: 6 })}
            </Text>
          </View>
          <MonthlyTrend points={points} locale={locale} emptyLabel={t("trendEmpty")} />
        </Card>
      </Screen>
    </>
  );
}

function PaydayCard({
  payday,
  locale,
}: {
  payday: NonNullable<ReturnType<typeof useOpenPayday>["data"]> | null;
  locale: string;
}) {
  const t = useTranslations("dashboard");
  const { canWrite } = useMe();

  if (!payday) {
    return (
      <Card tone="accent">
        <Text variant="eyebrow" tone="accent">
          {t("nextPayday")}
        </Text>
        <Text variant="heading">{t("noIncome")}</Text>
        <Text variant="small" tone="secondary">
          {t("noIncomeDesc")}
        </Text>
        {canWrite ? (
          <Button title={t("startPayday")} onPress={() => router.push("/payday/new" as Href)} />
        ) : null}
      </Card>
    );
  }

  const done = payday.allocations.filter((line) => line.done).length;
  const money = (cents: number) => formatMoney(cents, payday.currency, locale, { compact: true });
  return (
    <Card tone="accent">
      <Text variant="eyebrow" tone="accent">
        {t("openPayday")}
      </Text>
      <Text variant="heading">{formatDate(payday.date, locale)}</Text>
      <Text variant="small" tone="secondary">
        {t("openPaydayDesc", { amount: money(payday.plan.unassignedCents) })}
      </Text>
      <Card style={{ gap: 6 }}>
        <Line label={t("income")} value={money(payday.amountCents)} />
        <Line label={t("transfersDone")} value={`${done} / ${payday.allocations.length}`} />
        <Line
          label={t("toAssign")}
          value={money(payday.plan.unassignedCents)}
          tone={payday.plan.unassignedCents === 0 ? "good" : "critical"}
        />
      </Card>
      <Button title={t("resumePayday")} onPress={() => router.push(`/payday/${payday.id}` as Href)} />
    </Card>
  );
}

/**
 * Riepilogo del budget del mese: assegnato, speso, disponibile e Pocket
 * sforati. Uguale alla scheda della panoramica del sito.
 */
function BudgetCard({
  envelopes,
  month,
  currency,
  locale,
}: {
  envelopes: EnvelopeRow[] | undefined;
  month: string;
  currency: string;
  locale: string;
}) {
  const t = useTranslations("budget");
  const tEnvelopes = useTranslations("envelopes");
  const { canWrite } = useMe();
  const palette = usePalette();
  if (!envelopes || envelopes.length === 0) return null;

  const totals = budgetTotals(envelopes, currency);
  const overspent = overspentEnvelopes(envelopes);
  const money = (cents: number, code = currency) => formatMoney(cents, code, locale, { compact: true });
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(
    new Date(`${month}T00:00:00Z`),
  );
  const title = t("homeTitle", { month: monthLabel });
  const over = totals.budgetedCents > 0 ? totals.spentCents > totals.budgetedCents : totals.spentCents > 0;

  return (
    <Card>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text variant="heading" style={{ flex: 1 }} numberOfLines={1}>
          {title.charAt(0).toUpperCase() + title.slice(1)}
        </Text>
        <Button
          title={t("seeBudget")}
          variant="ghost"
          size="sm"
          onPress={() => router.push("/more/budget" as Href)}
        />
      </View>

      <View style={{ flexDirection: "row", gap: space.md }}>
        <Figure label={t("assigned")} value={money(totals.assignedCents)} />
        <Figure label={tEnvelopes("spent")} value={money(totals.spentCents)} />
        <Figure
          label={tEnvelopes("available")}
          value={money(totals.availableCents)}
          critical={totals.availableCents < 0}
        />
      </View>

      <Progress
        ratio={over ? 1 : usedRatio({ spentCents: totals.spentCents, budgetedCents: totals.budgetedCents })}
        tone={over ? "critical" : "accent"}
      />
      <Text variant="caption" tone="muted">
        {t("usedPercent", { percent: Math.round(totals.usedRatio * 100) })}
      </Text>

      {overspent.length === 0 ? (
        <Text variant="small" tone="good" style={{ fontWeight: "600" }}>
          {t("allGood")}
        </Text>
      ) : (
        <View style={{ gap: 6, padding: 14, borderRadius: radius.card, backgroundColor: palette.criticalSoft }}>
          <Text variant="small" tone="critical" style={{ fontWeight: "700" }}>
            {t("overspentCount", { count: overspent.length })}
          </Text>
          {overspent.slice(0, 3).map((envelope) => (
            <View key={envelope.id} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
              <Text variant="small" style={{ flex: 1 }} numberOfLines={1}>
                {envelope.name}
              </Text>
              <Text variant="small" numeric tone="critical" style={{ fontWeight: "700" }}>
                {money(envelope.availableCents, envelope.accountCurrency)}
              </Text>
              {/* Il viewer vede gli sforamenti ma non li copre. */}
              {canWrite ? (
                <Button
                  title={t("cover")}
                  variant="ghost"
                  size="sm"
                  onPress={() => router.push(`/accounts/envelope/${envelope.id}?month=${month}` as Href)}
                />
              ) : null}
            </View>
          ))}
          {overspent.length > 3 ? (
            <Text variant="caption" tone="secondary">
              {t("overspentNames", {
                names: overspent
                  .slice(3)
                  .map((envelope) => envelope.name)
                  .join(", "),
              })}
            </Text>
          ) : null}
        </View>
      )}
    </Card>
  );
}

function Figure({ label, value, critical }: { label: string; value: string; critical?: boolean }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text variant="caption" tone="secondary">
        {label}
      </Text>
      <Text variant="subheading" numeric tone={critical ? "critical" : "ink"} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Line({ label, value, tone }: { label: string; value: string; tone?: "good" | "critical" }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
      <Text variant="small" tone="secondary">
        {label}
      </Text>
      <Text variant="small" numeric tone={tone ?? "ink"} style={{ fontWeight: "700" }}>
        {value}
      </Text>
    </View>
  );
}
