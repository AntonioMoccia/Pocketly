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
import { settleTransferAction } from "@/app/actions/transactions";
import { FilterSelect } from "./filter-select";
import { SelectIncome, SplitSelection } from "./split-selection";
import { BackLink } from "@/components/back-link";

export const dynamic = "force-dynamic";
export const metadata = { title: "Movimenti" };

type Filter = "all" | "toSplit" | "uncategorized" | "income" | "expense" | "transfer";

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

  // La lista e una sola, dal piu recente; la percentuale resta sul mese in
  // corso, come nel resto dell'app.
  const month = startOfMonth(today());
  const filter = (query.filter ?? "all") as Filter;

  const [rows, toSplit, envelopes, accounts, categories, todos, pending, rate] = await Promise.all([
    listTransactions({
      limit: 1000,
      accountId: query.account,
      envelopeId: query.envelope,
      categoryId: query.category,
      uncategorized: filter === "uncategorized" ? true : undefined,
      toSplit: filter === "toSplit" ? true : undefined,
      kind: filter === "income" || filter === "expense" || filter === "transfer" ? filter : undefined,
    }),
    // Il conteggio della linguetta "Da ripartire", qualunque filtro sia attivo.
    listTransactions({ toSplit: true, limit: 200 }),
    listEnvelopes({ month }),
    listAccounts(),
    listCategories(),
    listTransferTodos(),
    uncategorizedCount(),
    categorizationRate(month),
  ]);
  /** Un'entrata si sceglie per ripartirla se non lo e gia, nella valuta di casa. */
  const splittable = (row: TransactionRow) =>
    canWrite && row.amount > 0 && !row.incomeEventId && !row.ignored && !row.transferGroupId && row.currency === base;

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

  const filters: Filter[] = ["all", "toSplit", "uncategorized", "income", "expense"];
  const counts: Partial<Record<Filter, number>> = { toSplit: toSplit.length, uncategorized: pending };
  const activeFilters = (["account", "envelope", "category"] as const).filter((key) => query[key]).length +
    (filter === "transfer" ? 1 : 0);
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

  const selectable = items.some((entry) => entry.item.type === "single" && splittable(entry.item.row));
  const aside = todos.length > 0 || rate.total > 0;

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

      <div className="space-y-3">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {filters.map((value) => {
            const count = counts[value] ?? 0;
            return (
              <Link
                key={value}
                href={hrefFor(value)}
                aria-current={filter === value ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
                  filter === value
                    ? "border-ink bg-ink text-surface-1"
                    : count > 0
                      ? "border-transparent bg-accent-soft text-accent-ink"
                      : "border-border bg-surface-1 text-ink-secondary hover:text-ink",
                )}
              >
                {t(`filters.${value}`)}
                {count > 0 ? ` · ${count}` : null}
              </Link>
            );
          })}
        </div>

        {/* I filtri meno usati stanno chiusi: aperti se ce n'e uno attivo. */}
        <details open={activeFilters > 0} className="group rounded-card border border-border bg-surface-1">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-sm font-semibold text-ink">
            <span>
              {t("filtersButton")}
              {activeFilters > 0 ? (
                <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent-ink">
                  {t("filtersActive", { count: activeFilters })}
                </span>
              ) : null}
            </span>
            <span aria-hidden="true" className="text-ink-muted transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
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
              options={categories
                .filter((category) => category.kind !== "transfer")
                .map((category) => ({
                  id: category.id,
                  name: category.name,
                  group: category.kind === "income" ? t("filters.income") : t("filters.expense"),
                }))}
            />
            <Link
              href={hrefFor(filter === "transfer" ? "all" : "transfer")}
              className={cn(
                "rounded-full border px-4 py-2 text-sm font-semibold",
                filter === "transfer"
                  ? "border-ink bg-ink text-surface-1"
                  : "border-border text-ink-secondary hover:text-ink",
              )}
            >
              {t("onlyTransfers")}
            </Link>
            {activeFilters > 0 ? (
              <Link href="/transactions" className="px-2 text-sm font-semibold text-accent hover:underline">
                {t("clearFilters")}
              </Link>
            ) : null}
          </div>
        </details>
      </div>

      <div
        className={cn(
          "grid grid-cols-1 gap-4",
          aside && "lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start",
        )}
      >
        <SplitSelection currency={base} locale={locale}>
        <Card className={items.length === 0 ? "p-5" : undefined}>
          {items.length === 0 ? (
            <EmptyState
              title={filter === "toSplit" ? t("toSplitEmpty") : t("empty")}
              description={filter === "toSplit" ? t("toSplitEmptyDesc") : t("emptyDesc")}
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
                                selectable={selectable}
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
                                selectable={selectable}
                                splittable={splittable(item.row)}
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

        </SplitSelection>

        {aside ? (
        <div className="space-y-4 lg:sticky lg:top-20">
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
        ) : null}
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
  selectable,
  splittable,
}: {
  row: TransactionRow;
  accountLabel: string;
  t: T;
  locale: string;
  /** In lista ci sono entrate da scegliere: le righe lasciano lo spazio della spunta. */
  selectable: boolean;
  splittable: boolean;
}) {
  const income = row.amount > 0;
  const uncategorized = !row.categoryId && !row.ignored;

  return (
    <li className="flex items-center gap-1">
      {splittable ? (
        <SelectIncome id={row.id} amountCents={row.amount} label={row.description} />
      ) : selectable ? (
        <span className="w-8 shrink-0" aria-hidden="true" />
      ) : null}
      {/* La riga intera apre il movimento; "Ripartisci" sta sopra, cliccabile da solo. */}
      <div
        className={cn(
          ROW_GRID,
          "relative min-w-0 flex-1",
          income ? "bg-good-soft/60" : uncategorized ? "bg-accent-soft/40" : null,
        )}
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
          <Link
            href={`/transactions/${row.id}`}
            className="block truncate font-semibold text-ink after:absolute after:inset-0 after:rounded-chip"
          >
            {row.description}
          </Link>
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
          {splittable ? (
            <Link
              href={`/payday?transaction=${row.id}#start`}
              className="relative z-10 inline-block rounded-full border border-accent/40 bg-surface-1 px-3 py-1 text-xs font-semibold text-accent hover:bg-accent hover:text-white"
            >
              {t("splitOne")}
            </Link>
          ) : income ? (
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
      </div>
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
  selectable,
}: {
  selectable: boolean;
  item: Extract<Item, { type: "transfer" }>;
  fromLabel: string;
  toLabel: string;
  t: T;
  locale: string;
}) {
  return (
    <li className="flex items-center gap-1">
      {selectable ? <span className="w-8 shrink-0" aria-hidden="true" /> : null}
      <Link href={`/transactions/${item.out.id}`} className={cn(ROW_GRID, "min-w-0 flex-1")}>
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
