import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import {
  categorizationRate,
  listTransactions,
  listTransferTodos,
  uncategorizedCount,
  type TransactionRow,
} from "@/data/transactions";
import { listEnvelopes } from "@/data/envelopes";
import { listAccounts } from "@/data/accounts";
import { listCategories } from "@/data/categories";
import { formatMoney } from "@pocketly/domain/money";
import { startOfMonth, today } from "@pocketly/domain/date";
import { Alert, Badge, Button, Card, EmptyState, LinkButton, PageHeader, cn, pocketDot } from "@/components/ui";
import { EnvelopeBar } from "@/components/charts";
import { settleTransferAction } from "@/app/actions/transactions";
import { FilterSelect } from "./filter-select";
import { BackLink } from "@/components/back-link";

export const dynamic = "force-dynamic";
export const metadata = { title: "Movimenti" };

type Filter = "all" | "uncategorized" | "income" | "expense" | "transfer";

/** Una riga della lista: un movimento, o le due gambe di un giroconto. */
type Item =
  | { type: "single"; row: TransactionRow }
  | { type: "transfer"; out: TransactionRow; in: TransactionRow | null };

type T = Awaited<ReturnType<typeof getTranslations<"transactions">>>;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; account?: string; envelope?: string; category?: string; created?: string; merged?: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("transactions");
  const { locale } = context;
  // Come nell'app: il viewer non importa e non spunta i giroconti.
  const canWrite = context.role !== "viewer";
  const base = context.household.baseCurrency;
  const query = await searchParams;

  // La lista e una sola, dal piu recente; Pocket e percentuale restano sul
  // mese in corso, come nel resto dell'app.
  const month = startOfMonth(today());
  const filter = (query.filter ?? "all") as Filter;

  const [rows, envelopes, accounts, categories, todos, pending, rate] = await Promise.all([
    listTransactions({
      limit: 1000,
      accountId: query.account,
      envelopeId: query.envelope,
      categoryId: query.category,
      uncategorized: filter === "uncategorized" ? true : undefined,
      kind: filter === "income" || filter === "expense" || filter === "transfer" ? filter : undefined,
    }),
    listEnvelopes({ month }),
    listAccounts(),
    listCategories(),
    listTransferTodos(),
    uncategorizedCount(),
    categorizationRate(month),
  ]);

  const accountById = new Map(accounts.map((account) => [account.id, account]));
  /** "Revolut · Sfizi" per un Pocket, il nome per un conto. */
  const accountLabel = (accountId: string, fallback: string) => {
    const account = accountById.get(accountId);
    if (!account) return fallback;
    const parent = account.parentId ? accountById.get(account.parentId) : undefined;
    return parent ? `${parent.name} · ${account.name}` : account.name;
  };

  // Le due gambe di un giroconto diventano una riga sola, sul giorno dell'uscita.
  const legs = new Map<string, TransactionRow[]>();
  for (const row of rows) {
    if (row.transferGroupId) legs.set(row.transferGroupId, [...(legs.get(row.transferGroupId) ?? []), row]);
  }
  const items: { date: string; item: Item }[] = [];
  const seenGroups = new Set<string>();
  for (const row of rows) {
    if (!row.transferGroupId) {
      items.push({ date: row.date, item: { type: "single", row } });
      continue;
    }
    if (seenGroups.has(row.transferGroupId)) continue;
    seenGroups.add(row.transferGroupId);
    const pair = legs.get(row.transferGroupId) ?? [row];
    const out = pair.find((leg) => leg.amount < 0) ?? pair[0]!;
    const incoming = pair.find((leg) => leg !== out) ?? null;
    items.push({ date: out.date, item: { type: "transfer", out, in: incoming } });
  }

  // Per mese, poi per giorno, come un estratto conto.
  const byMonth = new Map<string, Map<string, Item[]>>();
  for (const { date, item } of items) {
    const key = startOfMonth(date);
    const days = byMonth.get(key) ?? new Map<string, Item[]>();
    days.set(date, [...(days.get(date) ?? []), item]);
    byMonth.set(key, days);
  }
  const monthFormat = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const dayFormat = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  const monthLabel = monthFormat.format(new Date(`${month}T00:00:00Z`));

  const filters: Filter[] = ["all", "uncategorized", "income", "expense", "transfer"];
  const hrefFor = (value: Filter) => {
    const params = new URLSearchParams();
    if (value !== "all") params.set("filter", value);
    for (const key of ["account", "envelope", "category"] as const) {
      const current = query[key];
      if (current) params.set(key, current);
    }
    const search = params.toString();
    return search ? `/transactions?${search}` : "/transactions";
  };

  const overspent = envelopes.filter((envelope) => envelope.overspent);
  const others = envelopes.filter((envelope) => !envelope.overspent);
  const money = (cents: number) => formatMoney(cents, base, locale, { compact: true });

  return (
    <div className="space-y-5">
      {query.account && accountById.has(query.account) ? (
        <div className="flex flex-wrap items-center gap-3">
          <BackLink fallback={`/accounts/${query.account}`} label={accountById.get(query.account)!.name} />
          <Link
            href="/transactions"
            className="rounded-full bg-surface-2 px-3 py-1 text-xs font-semibold text-ink-secondary hover:text-ink"
          >
            {t("filteredBy", { name: accountById.get(query.account)!.name })} ×
          </Link>
        </div>
      ) : null}

      <PageHeader
        eyebrow={t("eyebrow", { count: rows.length })}
        title={t("title")}
        actions={
          canWrite ? (
            <div className="flex flex-wrap gap-2">
              <LinkButton href="/transactions/import" variant="secondary">
                {t("importShort")}
              </LinkButton>
              <LinkButton href="/transactions/new">{t("newButton")}</LinkButton>
            </div>
          ) : undefined
        }
      />

      {query.merged ? <Alert tone="good">{t("mergedNotice")}</Alert> : null}
      {query.created ? <Alert tone="good">{t("createdNotice")}</Alert> : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {filters.map((value) => (
            <Link
              key={value}
              href={hrefFor(value)}
              className={cn(
                "rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
                filter === value
                  ? "border-ink bg-ink text-surface-1"
                  : value === "uncategorized" && pending > 0
                    ? "border-transparent bg-accent-soft text-accent-ink"
                    : "border-border bg-surface-1 text-ink-secondary hover:text-ink",
              )}
            >
              {t(`filters.${value}`)}
              {value === "uncategorized" && pending > 0 ? ` · ${pending}` : null}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <FilterSelect
            param="account"
            label={t("filterAccount")}
            allLabel={t("filterAll")}
            options={accounts
              .filter((account) => !account.parentId)
              .map((account) => ({ id: account.id, name: account.name }))}
          />
          <FilterSelect
            param="envelope"
            label={t("filterPocket")}
            allLabel={t("filterAll")}
            options={envelopes.map((envelope) => ({ id: envelope.id, name: envelope.name }))}
          />
          <FilterSelect
            param="category"
            label={t("filterCategory")}
            allLabel={t("filterAllFem")}
            options={categories.map((category) => ({ id: category.id, name: category.name }))}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
        <Card className={items.length === 0 ? "p-5" : undefined}>
          {items.length === 0 ? (
            <EmptyState
              title={t("empty")}
              description={t("emptyDesc")}
              action={
                canWrite ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <LinkButton href="/transactions/new">{t("newButton")}</LinkButton>
                    <LinkButton href="/transactions/import" variant="secondary">
                      {t("import")}
                    </LinkButton>
                  </div>
                ) : undefined
              }
            />
          ) : (
            // Su desktop scorre la card, non la pagina; su mobile scorre la pagina.
            <div className="space-y-6 px-5 pb-5 lg:max-h-[calc(100dvh-18rem)] lg:min-h-96 lg:overflow-y-auto lg:overscroll-contain lg:rounded-card">
              {[...byMonth.entries()].map(([monthKey, days]) => (
                <section key={monthKey}>
                  {/* Resta in cima scorrendo: sotto l'header mobile, in cima alla card su desktop. */}
                  <h2 className="sticky top-16 z-10 -mx-5 bg-surface-1/95 px-5 pb-2 pt-4 text-base font-bold text-ink backdrop-blur first-letter:uppercase lg:top-0">
                    {monthFormat.format(new Date(`${monthKey}T00:00:00Z`))}
                  </h2>
                  <div className="mt-2 space-y-5">
                    {[...days.entries()].map(([date, dayItems]) => (
                      <section key={date}>
                        <h3 className="mb-2 text-sm font-semibold text-ink-muted first-letter:uppercase">
                          {dayFormat.format(new Date(`${date}T00:00:00Z`))}
                        </h3>
                        <ul className="space-y-1.5">
                          {dayItems.map((item) =>
                            item.type === "transfer" ? (
                              <TransferRow
                                key={item.out.id}
                                item={item}
                                fromLabel={accountLabel(item.out.accountId, item.out.accountName)}
                                toLabel={item.in ? accountLabel(item.in.accountId, item.in.accountName) : "?"}
                                t={t}
                                locale={locale}
                              />
                            ) : (
                              <TransactionLine
                                key={item.row.id}
                                row={item.row}
                                accountLabel={accountLabel(item.row.accountId, item.row.accountName)}
                                t={t}
                                locale={locale}
                              />
                            ),
                          )}
                        </ul>
                      </section>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-4 lg:sticky lg:top-20">
          <Card className="p-5">
            <h2 className="text-lg font-bold text-ink">{t("envelopesTitle", { month: monthLabel })}</h2>

            {envelopes.length === 0 ? (
              <p className="mt-3 text-sm text-ink-muted">{t("noEnvelopes")}</p>
            ) : (
              <ul className="mt-3 space-y-3.5">
                {overspent.map((envelope) => (
                  <li key={envelope.id}>
                    <Link href={`/envelopes/${envelope.id}`} className="block rounded-2xl bg-critical-soft p-3.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate font-bold text-ink">
                          {envelope.name} · {t("overspentLabel")}
                        </span>
                        <span className="tabular shrink-0 font-bold text-critical">
                          {formatMoney(envelope.availableCents, base, locale)}
                        </span>
                      </div>
                      <EnvelopeBar className="mt-1.5" spent={envelope.spentCents} assigned={envelope.budgetedCents} />
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink-secondary">
                          {t("spentOf", { spent: money(envelope.spentCents), assigned: money(envelope.budgetedCents) })}
                        </span>
                        <span className="font-bold text-critical">{t("coverNow")}</span>
                      </div>
                    </Link>
                  </li>
                ))}
                {others.slice(0, 5).map((envelope) => (
                  <li key={envelope.id}>
                    <Link href={`/envelopes/${envelope.id}`} className="block">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate font-semibold text-ink">
                          {envelope.name}
                          {envelope.kind === "virtual" ? (
                            <span className="ml-1.5 text-xs font-normal text-ink-muted">{t("inApp")}</span>
                          ) : null}
                        </span>
                        <span className="tabular shrink-0 font-bold text-ink">
                          {formatMoney(envelope.availableCents, base, locale)}
                        </span>
                      </div>
                      <EnvelopeBar className="mt-1.5" spent={envelope.spentCents} assigned={envelope.budgetedCents} />
                      <p className="mt-1 text-xs text-ink-muted">
                        {t("spentOf", { spent: money(envelope.spentCents), assigned: money(envelope.budgetedCents) })}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {others.length > 5 ? (
              <p className="mt-3 text-xs text-ink-muted">
                {t("moreEnvelopes", {
                  names: others
                    .slice(5)
                    .map((envelope) => envelope.name)
                    .join(", "),
                })}
              </p>
            ) : null}
          </Card>

          {todos.length > 0 ? (
            <Card tone="warning" className="p-5">
              <h2 className="font-bold text-ink">{t("transfersTodo", { count: todos.length })}</h2>
              <ul className="mt-3 space-y-2">
                {todos.map((todo) => (
                  <li
                    key={todo.id}
                    className="flex items-center justify-between gap-2 rounded-2xl bg-surface-1 px-3.5 py-2.5 text-sm"
                  >
                    <span className="min-w-0 truncate text-ink-secondary">
                      {todo.fromAccountName} → {todo.toAccountName}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="tabular font-bold text-ink">
                        {formatMoney(todo.amount, todo.currency.trim(), locale, { compact: true })}
                      </span>
                      {canWrite ? (
                        <form action={settleTransferAction}>
                          <input type="hidden" name="todoId" value={todo.id} />
                          <input type="hidden" name="done" value="true" />
                          <Button type="submit" variant="ghost" size="sm" aria-label={t("markTransferDone")}>
                            ✓
                          </Button>
                        </form>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink-secondary">{t("transfersAutoNote")}</p>
            </Card>
          ) : null}

          {rate.total > 0 ? (
            <Card className="p-5">
              <p className="text-sm text-ink-secondary">{t("categorizationRate")}</p>
              <p className="tabular mt-1 text-2xl font-extrabold text-ink">
                {new Intl.NumberFormat(locale, { style: "percent" }).format(rate.ratio)}
              </p>
              <Badge tone={rate.ratio >= 0.8 ? "good" : "warning"} className="mt-2">
                {rate.ratio >= 0.8 ? t("rateGood") : t("rateLow")}
              </Badge>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const ROW_GRID =
  "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-chip px-3 py-2.5 transition-colors hover:bg-surface-2 sm:grid-cols-[auto_minmax(0,1fr)_9rem_8rem_auto]";

/** Riga di un movimento: icona, testi, categoria, Pocket, importo. */
function TransactionLine({
  row,
  accountLabel,
  t,
  locale,
}: {
  row: TransactionRow;
  accountLabel: string;
  t: T;
  locale: string;
}) {
  const income = row.amount > 0;
  const uncategorized = !row.categoryId && !row.ignored;

  return (
    <li>
      <Link
        href={`/transactions/${row.id}`}
        className={cn(ROW_GRID, income ? "bg-good-soft/60" : uncategorized ? "bg-accent-soft/40" : null)}
      >
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold",
            income ? "bg-good-soft text-good" : "bg-surface-2 text-ink-secondary",
          )}
          aria-hidden="true"
        >
          {income ? "€" : row.description.slice(0, 1).toUpperCase()}
        </span>

        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink">{row.description}</span>
          <span className="block truncate text-xs text-ink-muted">
            {accountLabel}
            {/* Su mobile categoria e Pocket stanno qui sotto. */}
            <span className="sm:hidden">
              {row.categoryName ? ` · ${row.categoryName}` : ` · ${t("toCategorize")}`}
              {row.envelopeName ? ` · ${row.envelopeName}` : ""}
            </span>
          </span>
        </span>

        <span className="hidden min-w-0 sm:block">
          {income ? (
            <span className="inline-block max-w-full truncate rounded-full bg-good-soft px-3 py-1 text-xs font-semibold text-good">
              {row.categoryName ?? t("incomeChip")}
            </span>
          ) : row.categoryName ? (
            <span className="inline-block max-w-full truncate rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-ink-secondary">
              {row.categoryName}
            </span>
          ) : (
            <span className="inline-block rounded-full border border-accent/40 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-ink">
              {t("chooseCategory")}
            </span>
          )}
        </span>

        <span className="hidden min-w-0 sm:block">
          {income ? (
            <span className={cn("text-xs font-semibold", row.incomeEventId ? "text-good" : "text-accent")}>
              {row.incomeEventId ? t("splitDoneShort") : t("toSplitShort")}
            </span>
          ) : row.envelopeName ? (
            <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-secondary">
              <span
                aria-hidden="true"
                className={cn("size-2 shrink-0 rounded-full", pocketDot(row.envelopeColor ?? 0))}
              />
              {row.envelopeName}
            </span>
          ) : (
            <span className="text-ink-muted">—</span>
          )}
        </span>

        <span className={cn("tabular shrink-0 text-right font-bold", income ? "text-good" : "text-ink")}>
          {formatMoney(row.amount, row.currency, locale, { showSign: income })}
        </span>
      </Link>
    </li>
  );
}

/** Le due gambe di un giroconto in una riga sola, esclusa da spese ed entrate. */
function TransferRow({
  item,
  fromLabel,
  toLabel,
  t,
  locale,
}: {
  item: Extract<Item, { type: "transfer" }>;
  fromLabel: string;
  toLabel: string;
  t: T;
  locale: string;
}) {
  return (
    <li>
      <Link href={`/transactions/${item.out.id}`} className={ROW_GRID}>
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-sm font-bold text-ink-muted"
          aria-hidden="true"
        >
          ⇄
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold text-ink">
            {t("transferTitle", { from: fromLabel, to: toLabel })}
          </span>
          <span className="block truncate text-xs text-ink-muted">
            {t("transferMatched", { count: item.in ? 2 : 1 })}
          </span>
        </span>
        <span className="hidden sm:block">
          <span className="inline-block rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-ink-muted">
            {t("transferExcludedChip")}
          </span>
        </span>
        <span className="hidden sm:block" />
        <span className="tabular shrink-0 text-right font-bold text-ink-muted">
          {formatMoney(Math.abs(item.out.amount), item.out.currency, locale)}
        </span>
      </Link>
    </li>
  );
}
