import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { coverageFor, listEnvelopes, type Coverage } from "@/data/envelopes";
import { listIncomes } from "@/data/payday";
import { formatMoney } from "@pocketly/domain/money";
import { startOfMonth, today } from "@pocketly/domain/date";
import {
  budgetMonthParam,
  budgetTotals,
  groupBudget,
  overspentEnvelopes,
  parseBudgetMonth,
  shiftBudgetMonth,
  unassignedIncome,
} from "@pocketly/domain/budget";
import { Alert, Badge, Card, EmptyState, PageHeader, cn } from "@/components/ui";
import { EnvelopeBar } from "@/components/charts";
import { CoverPanel } from "../envelopes/[id]/cover-panel";
import { MoveForm } from "./move-form";

export const dynamic = "force-dynamic";

/**
 * Budget del mese: totali, tutti i Pocket raggruppati per conto principale,
 * coperture degli sforamenti e spostamenti. Uguale alla schermata dell'app
 * (`apps/mobile/src/app/(tabs)/more/budget.tsx`).
 */
export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("budget");
  const tEnvelopes = await getTranslations("envelopes");
  const tTransactions = await getTranslations("transactions");
  const { locale, household } = context;
  const base = household.baseCurrency;

  const now = today(household.timezone);
  const currentMonth = startOfMonth(now);
  const month = parseBudgetMonth((await searchParams).month, now);
  const isCurrent = month === currentMonth;
  // Come nel resto del sito: il viewer vede tutto ma non copre ne sposta.
  // Coperture e spostamenti hanno la data di oggi: si fanno dal mese corrente.
  const canWrite = context.role !== "viewer";
  const canAct = canWrite && isCurrent;

  const [envelopes, incomes] = await Promise.all([listEnvelopes({ month }), listIncomes(500)]);
  const overspent = overspentEnvelopes(envelopes);
  const coverages = new Map<string, Coverage>();
  if (canAct) {
    const rows = await Promise.all(overspent.map((envelope) => coverageFor(envelope.id, month)));
    rows.forEach((coverage, index) => coverages.set(overspent[index]!.id, coverage));
  }

  const totals = budgetTotals(envelopes, base);
  const groups = groupBudget(envelopes);
  const income = unassignedIncome(incomes, month, base);
  const money = (cents: number, currency = base) => formatMoney(cents, currency, locale);
  const compact = (cents: number, currency = base) =>
    formatMoney(cents, currency, locale, { compact: true });
  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}T00:00:00Z`));
  const hrefFor = (target: string) => `/budget?month=${budgetMonthParam(target)}`;

  return (
    <div className="space-y-5">
      <PageHeader title={t("title")} description={t("description")} />

      <nav className="flex flex-wrap items-center gap-2" aria-label={t("title")}>
        <Link
          href={hrefFor(shiftBudgetMonth(month, -1))}
          className="flex size-10 items-center justify-center rounded-full border border-border bg-surface-1 text-ink hover:bg-surface-2"
          aria-label={t("previousMonth")}
        >
          ‹
        </Link>
        <p className="min-w-40 text-center text-lg font-bold capitalize text-ink">{monthLabel}</p>
        <Link
          href={hrefFor(shiftBudgetMonth(month, 1))}
          className="flex size-10 items-center justify-center rounded-full border border-border bg-surface-1 text-ink hover:bg-surface-2"
          aria-label={t("nextMonth")}
        >
          ›
        </Link>
        {!isCurrent ? (
          <Link href="/budget" className="ml-1 text-sm font-semibold text-accent hover:underline">
            {t("currentMonth")}
          </Link>
        ) : null}
      </nav>

      <Card className="p-5">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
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
        </div>

        <EnvelopeBar className="mt-4" spent={totals.spentCents} assigned={totals.budgetedCents} />
        <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-ink-muted">
          <span>{t("usedPercent", { percent: Math.round(totals.usedRatio * 100) })}</span>
          <span>
            {t("budgeted")} {money(totals.budgetedCents)}
            {totals.carryOverCents !== 0 ? ` · ${t("carryOverLine", { amount: money(totals.carryOverCents) })}` : ""}
          </span>
        </div>

        {income.count > 0 ? (
          <p className="mt-2 text-xs text-ink-muted">
            {t("income")}: {money(income.incomeCents)}
            {income.unassignedCents > 0
              ? ` · ${t("unassignedDesc", { amount: money(income.unassignedCents) })}`
              : ""}
          </p>
        ) : null}

        {totals.overspentCount > 0 ? (
          <p className="mt-3 text-sm font-semibold text-critical">
            {t("overspentCount", { count: totals.overspentCount })} ·{" "}
            {t("overspentTotal", { amount: money(totals.overspentCents) })}
          </p>
        ) : (
          <p className="mt-3 text-sm font-semibold text-good">{t("allGood")}</p>
        )}

        {totals.excludedCount > 0 ? (
          <p className="mt-1 text-xs text-ink-muted">
            {t("excludedCurrencies", { count: totals.excludedCount })}
          </p>
        ) : null}
      </Card>

      {canWrite && !isCurrent ? <Alert>{t("actionsCurrentMonth")}</Alert> : null}

      {envelopes.length === 0 ? (
        <EmptyState title={tTransactions("noEnvelopes")} />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
          <div className="space-y-4">
            {groups.map((group) => (
              <Card key={group.key} className="p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-bold text-ink">{group.name ?? t("virtualGroup")}</h2>
                  <span className="tabular text-sm text-ink-secondary">
                    {t("groupAvailable", { amount: compact(group.availableCents, group.currency) })}
                  </span>
                </div>

                <ul className="mt-3 space-y-3">
                  {group.envelopes.map((envelope) => {
                    const currency = envelope.accountCurrency;
                    const coverage = coverages.get(envelope.id);
                    return (
                      <li
                        key={envelope.id}
                        className={cn("rounded-2xl p-3.5", envelope.overspent ? "bg-critical-soft" : "bg-surface-2/60")}
                      >
                        <Link href={`/envelopes/${envelope.id}?month=${month}`} className="block">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0 truncate font-bold text-ink">
                              {envelope.name}
                              {envelope.overspent ? ` · ${tTransactions("overspentLabel")}` : ""}
                              {envelope.kind === "virtual" ? (
                                <span className="ml-1.5 text-xs font-normal text-ink-muted">
                                  {envelope.accountName}
                                </span>
                              ) : null}
                            </span>
                            <span
                              className={cn(
                                "tabular shrink-0 font-bold",
                                envelope.overspent ? "text-critical" : "text-ink",
                              )}
                            >
                              {money(envelope.availableCents, currency)}
                            </span>
                          </div>
                          <EnvelopeBar
                            className="mt-1.5"
                            spent={envelope.spentCents}
                            assigned={envelope.budgetedCents}
                          />
                          <div className="mt-1 flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs text-ink-secondary">
                            <span>
                              {tTransactions("spentOf", {
                                spent: compact(envelope.spentCents, currency),
                                assigned: compact(envelope.budgetedCents, currency),
                              })}
                            </span>
                            <span className="text-ink-muted">
                              {envelope.carryOverCents !== 0
                                ? `${t("carryOverLine", { amount: compact(envelope.carryOverCents, currency) })} · `
                                : ""}
                              {envelope.leftoverPolicy === "sweep"
                                ? tEnvelopes("policySweep")
                                : tEnvelopes("policyAccumulate")}
                            </span>
                          </div>
                        </Link>

                        {envelope.overspent && coverage ? (
                          <details className="mt-2 group">
                            <summary className="inline-flex cursor-pointer list-none items-center">
                              <Badge tone="critical" className="cursor-pointer">
                                {t("cover")}{" "}
                                {compact(envelope.overspentByCents, currency)}
                              </Badge>
                            </summary>
                            <div className="mt-3">
                              <CoverPanel
                                embedded
                                envelope={{
                                  id: envelope.id,
                                  name: envelope.name,
                                  overspentByCents: envelope.overspentByCents,
                                  currency,
                                }}
                                options={coverage.options.map((option) => ({
                                  envelopeId: option.envelopeId,
                                  name: option.name,
                                  availableCents: option.availableCents,
                                  kind: option.kind,
                                  needsTransfer: option.needsTransfer,
                                  discouraged: option.discouraged,
                                }))}
                                locale={locale}
                              />
                            </div>
                          </details>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ))}
          </div>

          {canAct ? (
            <div className="lg:sticky lg:top-20">
              <MoveForm envelopes={envelopes} locale={locale} date={now} />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Figure({ label, value, critical }: { label: string; value: string; critical?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-ink-secondary">{label}</p>
      <p className={cn("tabular mt-1 truncate text-2xl font-extrabold", critical ? "text-critical" : "text-ink")}>
        {value}
      </p>
    </div>
  );
}

export const metadata = { title: "Budget" };
