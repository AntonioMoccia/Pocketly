/**
 * Budget del mese: totali, tutti i Pocket raggruppati per conto principale,
 * coperture degli sforamenti e spostamenti. Uguale alla pagina del sito
 * (`apps/web/src/app/(app)/budget/page.tsx`).
 */
import { useState } from "react";
import { Pressable, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import { startOfMonth, today } from "@pocketly/domain/date";
import {
  budgetMonthParam,
  budgetTotals,
  groupBudget,
  parseBudgetMonth,
  shiftBudgetMonth,
  unassignedIncome,
  usedRatio,
} from "@pocketly/domain/budget";
import { useCoverage, useEnvelopes, useIncomes, useRefreshAll, type EnvelopeRow } from "@/data/queries";
import { useMe } from "@/lib/session";
import { radius, space, usePalette } from "@/lib/theme";
import {
  Button,
  Card,
  Empty,
  ErrorView,
  Loading,
  Notice,
  Progress,
  Screen,
  Text,
} from "@/components/ui";
import { CoverPanel } from "@/components/cover-panel";
import { MovePanel } from "@/components/move-panel";

export default function BudgetScreen() {
  const params = useLocalSearchParams<{ month?: string }>();
  const t = useTranslations("budget");
  const tEnvelopes = useTranslations("envelopes");
  const tTransactions = useTranslations("transactions");
  const me = useMe();
  const { locale, currency } = me;
  const palette = usePalette();
  const refresh = useRefreshAll();

  const now = today(me.household.timezone);
  const currentMonth = startOfMonth(now);
  const month = parseBudgetMonth(params.month, now);
  const isCurrent = month === currentMonth;
  // Come nel resto dell'app: il viewer vede tutto ma non copre ne sposta.
  // Coperture e spostamenti hanno la data di oggi: si fanno dal mese corrente.
  const canAct = me.canWrite && isCurrent;

  const envelopes = useEnvelopes(month);
  const incomes = useIncomes(500);
  const [coverId, setCoverId] = useState<string | null>(null);
  const coverage = useCoverage(coverId ?? "", Boolean(coverId) && canAct, month);

  if (envelopes.error && !envelopes.data) {
    return <ErrorView error={envelopes.error} onRetry={refresh} />;
  }
  if (!envelopes.data) return <Loading />;

  const rows = envelopes.data;
  const totals = budgetTotals(rows, currency);
  const groups = groupBudget(rows);
  const income = unassignedIncome(incomes.data ?? [], month, currency);
  const money = (cents: number, code = currency) => formatMoney(cents, code, locale);
  const compact = (cents: number, code = currency) => formatMoney(cents, code, locale, { compact: true });
  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}T00:00:00Z`));
  const goTo = (target: string) => {
    setCoverId(null);
    router.setParams({ month: target === currentMonth ? undefined : budgetMonthParam(target) });
  };

  return (
    <>
      <Stack.Screen options={{ title: t("title") }} />
      <Screen refreshing={envelopes.isRefetching} onRefresh={refresh}>
        <Text variant="small" tone="secondary">
          {t("description")}
        </Text>

        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Button
            title="‹"
            variant="secondary"
            size="sm"
            onPress={() => goTo(shiftBudgetMonth(month, -1))}
          />
          <Text
            variant="subheading"
            style={{ flex: 1, textAlign: "center", textTransform: "capitalize" }}
            numberOfLines={1}
          >
            {monthLabel}
          </Text>
          <Button
            title="›"
            variant="secondary"
            size="sm"
            onPress={() => goTo(shiftBudgetMonth(month, 1))}
          />
        </View>
        {!isCurrent ? (
          <Button title={t("currentMonth")} variant="ghost" size="sm" onPress={() => goTo(currentMonth)} />
        ) : null}

        <Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: space.md }}>
            <Figure label={t("assigned")} value={money(totals.assignedCents)} />
            <Figure label={tEnvelopes("spent")} value={money(totals.spentCents)} />
            <Figure
              label={tEnvelopes("available")}
              value={money(totals.availableCents)}
              critical={totals.availableCents < 0}
            />
            {income.count > 0 ? (
              <Figure
                label={t("unassigned")}
                value={money(income.unassignedCents)}
                critical={income.unassignedCents > 0}
              />
            ) : null}
          </View>

          <BudgetBar spent={totals.spentCents} assigned={totals.budgetedCents} />
          <View style={{ gap: 2 }}>
            <Text variant="caption" tone="muted">
              {t("usedPercent", { percent: Math.round(totals.usedRatio * 100) })}
            </Text>
            <Text variant="caption" tone="muted">
              {`${t("budgeted")} ${money(totals.budgetedCents)}`}
              {totals.carryOverCents !== 0
                ? ` · ${t("carryOverLine", { amount: money(totals.carryOverCents) })}`
                : ""}
            </Text>
            {income.count > 0 ? (
              <Text variant="caption" tone="muted">
                {`${t("income")}: ${money(income.incomeCents)}`}
                {income.unassignedCents > 0
                  ? ` · ${t("unassignedDesc", { amount: money(income.unassignedCents) })}`
                  : ""}
              </Text>
            ) : null}
          </View>

          {totals.overspentCount > 0 ? (
            <Text variant="small" tone="critical" style={{ fontWeight: "600" }}>
              {`${t("overspentCount", { count: totals.overspentCount })} · ${t("overspentTotal", {
                amount: money(totals.overspentCents),
              })}`}
            </Text>
          ) : (
            <Text variant="small" tone="good" style={{ fontWeight: "600" }}>
              {t("allGood")}
            </Text>
          )}
          {totals.excludedCount > 0 ? (
            <Text variant="caption" tone="muted">
              {t("excludedCurrencies", { count: totals.excludedCount })}
            </Text>
          ) : null}
        </Card>

        {me.canWrite && !isCurrent ? <Notice>{t("actionsCurrentMonth")}</Notice> : null}

        {rows.length === 0 ? (
          <Empty title={tTransactions("noEnvelopes")} />
        ) : (
          groups.map((group) => (
            <Card key={group.key}>
              <View
                style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: space.md }}
              >
                <Text variant="heading" style={{ flex: 1 }} numberOfLines={1}>
                  {group.name ?? t("virtualGroup")}
                </Text>
                <Text variant="small" tone="secondary" numeric>
                  {t("groupAvailable", { amount: compact(group.availableCents, group.currency) })}
                </Text>
              </View>

              {group.envelopes.map((envelope) => (
                <View
                  key={envelope.id}
                  style={{
                    gap: 6,
                    padding: 14,
                    borderRadius: radius.card,
                    backgroundColor: envelope.overspent ? palette.criticalSoft : palette.surface2,
                  }}
                >
                  <EnvelopeLine
                    envelope={envelope}
                    month={month}
                    locale={locale}
                    overspentLabel={tTransactions("overspentLabel")}
                    spentOf={tTransactions("spentOf", {
                      spent: compact(envelope.spentCents, envelope.accountCurrency),
                      assigned: compact(envelope.budgetedCents, envelope.accountCurrency),
                    })}
                    detail={`${
                      envelope.carryOverCents !== 0
                        ? `${t("carryOverLine", { amount: compact(envelope.carryOverCents, envelope.accountCurrency) })} · `
                        : ""
                    }${envelope.leftoverPolicy === "sweep" ? tEnvelopes("policySweep") : tEnvelopes("policyAccumulate")}`}
                  />

                  {envelope.overspent && canAct ? (
                    <View style={{ gap: space.sm }}>
                      <Button
                        title={
                          coverId === envelope.id
                            ? t("cover")
                            : `${t("cover")} ${compact(envelope.overspentByCents, envelope.accountCurrency)}`
                        }
                        variant={coverId === envelope.id ? "secondary" : "danger"}
                        size="sm"
                        style={{ alignSelf: "flex-start" }}
                        onPress={() => setCoverId(coverId === envelope.id ? null : envelope.id)}
                      />
                      {coverId === envelope.id ? (
                        coverage.data && coverage.data.target.id === envelope.id ? (
                          <CoverPanel
                            envelope={envelope}
                            coverage={coverage.data}
                            locale={locale}
                            timeZone={me.household.timezone}
                          />
                        ) : (
                          <Text variant="caption" tone="muted">
                            {"…"}
                          </Text>
                        )
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ))}
            </Card>
          ))
        )}

        {canAct && rows.length > 0 ? (
          <MovePanel envelopes={rows} locale={locale} timeZone={me.household.timezone} />
        ) : null}
      </Screen>
    </>
  );
}

/** Riga di un Pocket: nome, disponibile, barra e dettagli; porta al dettaglio. */
function EnvelopeLine({
  envelope,
  month,
  locale,
  overspentLabel,
  spentOf,
  detail,
}: {
  envelope: EnvelopeRow;
  month: string;
  locale: string;
  overspentLabel: string;
  spentOf: string;
  detail: string;
}) {
  return (
    <Pressable
      onPress={() => router.push(`/accounts/envelope/${envelope.id}?month=${month}` as Href)}
      style={({ pressed }) => [{ gap: 6 }, pressed && { opacity: 0.6 }]}
    >
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: space.md }}>
        <Text numberOfLines={1} style={{ flex: 1, fontWeight: "700" }}>
          {envelope.overspent ? `${envelope.name} · ${overspentLabel}` : envelope.name}
          {envelope.kind === "virtual" ? (
            <Text variant="caption" tone="muted">{`  ${envelope.accountName}`}</Text>
          ) : null}
        </Text>
        <Text numeric tone={envelope.overspent ? "critical" : "ink"} style={{ fontWeight: "700" }}>
          {formatMoney(envelope.availableCents, envelope.accountCurrency, locale)}
        </Text>
      </View>
      <BudgetBar spent={envelope.spentCents} assigned={envelope.budgetedCents} />
      <Text variant="caption" tone="secondary">
        {spentOf}
      </Text>
      <Text variant="caption" tone="muted">
        {detail}
      </Text>
    </Pressable>
  );
}

/** Speso sul previsto: rossa e piena quando si sfora, come la barra del sito. */
function BudgetBar({ spent, assigned }: { spent: number; assigned: number }) {
  const over = assigned > 0 ? spent > assigned : spent > 0;
  return (
    <Progress
      ratio={over ? 1 : usedRatio({ spentCents: spent, budgetedCents: assigned })}
      tone={over ? "critical" : "accent"}
    />
  );
}

function Figure({ label, value, critical }: { label: string; value: string; critical?: boolean }) {
  return (
    <View style={{ width: "50%", gap: 2, paddingRight: space.sm }}>
      <Text variant="caption" tone="secondary">
        {label}
      </Text>
      <Text variant="subheading" numeric tone={critical ? "critical" : "ink"} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
