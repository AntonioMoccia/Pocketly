import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { listAccounts } from "@/data/accounts";
import { listBankConnections } from "@/data/bank";
import { accountConsistency, listEnvelopes } from "@/data/envelopes";
import { currentNetWorth } from "@/data/networth";
import { ratesForDate } from "@/data/fx";
import { buildAccountTree, totalWithChildren } from "@pocketly/domain/networth";
import { formatMoney, toMajor } from "@pocketly/domain/money";
import { daysBetween, startOfMonth, today } from "@pocketly/domain/date";
import { budgetMonthParam, parseBudgetMonth, shiftBudgetMonth } from "@pocketly/domain/budget";
import { Alert, Button, Card, EmptyState, LinkButton, PageHeader, cn, pocketTone } from "@/components/ui";
import { renewBankConnectionAction } from "@/app/actions/bank";
import { BalancesPanel } from "./balances-panel";
import { MoveForm } from "../budget/move-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pocket" };

const STALE_DAYS = 35;

/**
 * Pocket: i conti con i loro Pocket, in banca e nell'app, e per ognuno il
 * mese del budget. Conti e budget sono la stessa cosa vista da due lati:
 * qui si guardano insieme.
 */
export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("accounts");
  const tBank = await getTranslations("bank");
  const { household, locale } = context;
  // Come nell'app: il viewer vede tutto ma non trova i comandi di scrittura.
  const canWrite = context.role !== "viewer";
  const now = today();

  const localDay = today(household.timezone);
  const currentMonth = startOfMonth(localDay);
  const month = parseBudgetMonth((await searchParams).month, localDay);
  const isCurrent = month === currentMonth;
  const tBudget = await getTranslations("budget");

  const [accounts, rates, checks, connections, envelopes, netWorth] = await Promise.all([
    listAccounts(),
    ratesForDate(now),
    accountConsistency(),
    listBankConnections(),
    listEnvelopes({ month }),
    currentNetWorth(household.baseCurrency),
  ]);
  const liveEnvelopes = envelopes.filter((envelope) => !envelope.archived);
  const realOf = new Map(
    liveEnvelopes.filter((envelope) => envelope.kind === "real").map((envelope) => [envelope.accountId, envelope]),
  );
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}T00:00:00Z`),
  );
  const monthHref = (target: string) =>
    target === currentMonth ? "/accounts" : `/accounts?month=${budgetMonthParam(target)}`;

  // Conto Pocketly -> connessione bancaria che lo aggiorna.
  const connectionOf = new Map(
    connections.flatMap((connection) =>
      connection.accounts.flatMap((bankAccount) =>
        bankAccount.accountId ? [[bankAccount.accountId, connection] as const] : [],
      ),
    ),
  );

  const roots = buildAccountTree(accounts);
  const byAccount = new Map(accounts.map((account) => [account.id, account]));

  // Un Pocket riceve il saldo dalla banca se e collegato lui, o se e il
  // Principale di un conto collegato.
  const fromBank = (accountId: string) => {
    if (connectionOf.has(accountId)) return true;
    const account = byAccount.get(accountId);
    // Principale e Pocket virtuali di un conto collegato: li calcola il sync.
    return Boolean(
      account?.parentId && (account.isDefault || account.virtual) && connectionOf.has(account.parentId),
    );
  };

  // Una scheda per istituto, con dentro i conti e i loro Pocket.
  type Group = { name: string; roots: typeof roots; lastUpdate: string | null };
  const groups = new Map<string, Group>();
  for (const root of roots) {
    const account = byAccount.get(root.id)!;
    const key = account.institutionId ?? `__${root.id}`;
    const group = groups.get(key) ?? {
      name: account.institutionName ?? account.name,
      roots: [],
      lastUpdate: null,
    };
    group.roots.push(root);
    for (const id of [root.id, ...root.children.map((child) => child.id)]) {
      const date = byAccount.get(id)?.balanceDate;
      if (date && (!group.lastUpdate || date > group.lastUpdate)) group.lastUpdate = date;
    }
    groups.set(key, group);
  }

  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  /** "Collegata · aggiornata 2 ore fa", "Import CSV · 6 giorni fa", "Manuale · …". */
  function sourceLine(group: Group): string {
    const ids = group.roots.flatMap((root) => [root.id, ...root.children.map((child) => child.id)]);
    const connection = ids.map((id) => connectionOf.get(id)).find(Boolean);
    if (connection) {
      const virtualPockets = ids.some((id) => byAccount.get(id)?.virtual);
      if (virtualPockets) {
        return connection.lastSyncAt
          ? `${t("sourceLinked")} · ${t("sourcePocketsVirtual")} · ${sinceIso(connection.lastSyncAt)}`
          : `${t("sourceLinked")} · ${t("sourcePocketsVirtual")}`;
      }
      return connection.lastSyncAt
        ? `${t("sourceLinked")} · ${t("sourceUpdated", { when: sinceIso(connection.lastSyncAt) })}`
        : `${t("sourceLinked")} · ${tBank("neverSynced")}`;
    }
    const csv = ids.some((id) => byAccount.get(id)?.balanceSource === "csv");
    const label = csv ? t("sourceCsv") : t("sourceManual");
    return group.lastUpdate
      ? `${label} · ${relative.format(-daysBetween(group.lastUpdate, now), "day")}`
      : `${label} · ${t("neverUpdated")}`;
  }

  /** "2 ore fa", "ieri", "6 giorni fa". */
  function sinceIso(iso: string): string {
    const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
    if (minutes < 60) return relative.format(-Math.max(1, minutes), "minute");
    const hours = Math.round(minutes / 60);
    if (hours < 24) return relative.format(-hours, "hour");
    return relative.format(-Math.round(hours / 24), "day");
  }

  /** Importo senza simbolo, come nelle schede dei Pocket del disegno. */
  const plain = (cents: number, currency: string) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(toMajor(cents, currency));

  // Consensi bancari da rinnovare: un banner per connessione.
  const expiring = connections.filter(
    (connection) => connection.consent === "expiring" || connection.consent === "expired",
  );

  // Buste che promettono piu di quanto il conto contiene: va fatto notare.
  const inconsistent = checks.filter((check) => check.overAssigned);

  // Saldi vecchi: solo quelli che si aggiornano a mano.
  const stale = accounts.filter(
    (account) =>
      account.parentId &&
      !fromBank(account.id) &&
      (!account.balanceDate || daysBetween(account.balanceDate, now) > STALE_DAYS),
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={t("totalLine", {
          total: formatMoney(netWorth.totalCents, household.baseCurrency, locale, { compact: true }),
          accounts: roots.length,
        })}
        title={t("title")}
        actions={
          canWrite ? (
            <>
              <LinkButton href="/accounts/new" variant="secondary">
                {t("new")}
              </LinkButton>
              <LinkButton href="/accounts/balances" className="lg:hidden">
                {t("updateBalances")}
              </LinkButton>
            </>
          ) : undefined
        }
      />

      <nav className="flex flex-wrap items-center gap-2" aria-label={tBudget("title")}>
        <Link
          href={monthHref(shiftBudgetMonth(month, -1))}
          className="flex size-10 items-center justify-center rounded-full border border-border bg-surface-1 text-ink hover:bg-surface-2"
          aria-label={tBudget("previousMonth")}
        >
          ‹
        </Link>
        <p className="min-w-40 text-center text-lg font-bold capitalize text-ink">{monthLabel}</p>
        <Link
          href={monthHref(shiftBudgetMonth(month, 1))}
          className="flex size-10 items-center justify-center rounded-full border border-border bg-surface-1 text-ink hover:bg-surface-2"
          aria-label={tBudget("nextMonth")}
        >
          ›
        </Link>
        {!isCurrent ? (
          <Link href="/accounts" className="ml-1 text-sm font-semibold text-accent hover:underline">
            {tBudget("currentMonth")}
          </Link>
        ) : null}
      </nav>

      {expiring.map((connection) => (
        <Alert
          key={connection.id}
          tone={connection.consent === "expired" ? "critical" : "warning"}
          action={
            context.role === "owner" ? (
              <form action={renewBankConnectionAction}>
                <input type="hidden" name="connectionId" value={connection.id} />
                <input type="hidden" name="aspspName" value={connection.aspspName} />
                <input type="hidden" name="country" value={connection.aspspCountry} />
                <Button type="submit" variant="secondary" size="sm">
                  {t("renewNow")}
                </Button>
              </form>
            ) : null
          }
        >
          <strong>{connection.aspspName}:</strong>{" "}
          {connection.consent === "expired"
            ? t("consentExpiredBanner")
            : t("consentExpiringBanner", {
                days: connection.consentValidUntil
                  ? Math.max(
                      0,
                      Math.ceil((Date.parse(connection.consentValidUntil) - Date.now()) / 86_400_000),
                    )
                  : 0,
              })}
        </Alert>
      ))}

      {inconsistent.length > 0 ? (
        <Alert tone="warning" title={t("inconsistentTitle", { count: inconsistent.length })}>
          {inconsistent
            .map((check) =>
              t("inconsistentDetail", {
                account: check.accountName,
                envelopes: formatMoney(check.envelopesCents, check.currency, locale, { compact: true }),
                balance: formatMoney(check.balanceCents, check.currency, locale, { compact: true }),
              }),
            )
            .join(" · ")}
        </Alert>
      ) : null}

      {stale.length > 0 ? (
        <Alert
          tone="warning"
          title={t("staleTitle", { count: stale.length })}
          action={
            canWrite ? (
              <LinkButton href="/accounts/balances" variant="secondary" size="sm" className="lg:hidden">
                {t("updateShort")}
              </LinkButton>
            ) : null
          }
        >
          {t("staleDesc", { days: STALE_DAYS })}
        </Alert>
      ) : null}

      {accounts.length === 0 ? (
        <EmptyState
          title={t("empty")}
          description={t("emptyDesc")}
          action={canWrite ? <LinkButton href="/accounts/new">{t("new")}</LinkButton> : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
          <div className="space-y-4">
            {[...groups.entries()].map(([key, group], groupIndex) => {
              const total = group.roots.reduce(
                (sum, root) =>
                  sum + (totalWithChildren(accounts, root.id, household.baseCurrency, rates) ?? 0),
                0,
              );
              return (
                <Card key={key} className="p-5">
                  <header className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "flex size-10 shrink-0 items-center justify-center rounded-2xl font-bold",
                          pocketTone(groupIndex),
                        )}
                      >
                        {group.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-bold text-ink">{group.name}</p>
                        <p className="truncate text-xs text-ink-muted">{sourceLine(group)}</p>
                      </div>
                    </div>
                    <p className="tabular shrink-0 text-xl font-extrabold text-ink">
                      {formatMoney(total, household.baseCurrency, locale, { compact: true })}
                    </p>
                  </header>

                  <ul className="mt-4 space-y-4 sm:pl-13">
                    {group.roots.map((root) => {
                      const account = byAccount.get(root.id)!;
                      const children = root.children.map((child) => byAccount.get(child.id)!);
                      const mainPocket = children.find((child) => child.isDefault);
                      const pockets = children.filter((child) => !child.isDefault);
                      // I Pocket nell'app vivono nel saldo del conto (o del suo Non assegnato).
                      const inApp = liveEnvelopes.filter(
                        (envelope) =>
                          envelope.kind === "virtual" &&
                          (envelope.accountId === root.id || envelope.accountId === mainPocket?.id),
                      );
                      const looseCents = pockets.length > 0 || mainPocket ? (mainPocket?.balanceCents ?? 0) : account.balanceCents;
                      const unassigned =
                        looseCents - inApp.reduce((sum, envelope) => sum + Math.max(0, envelope.availableCents), 0);

                      return (
                        <li key={root.id} className="space-y-2">
                          {/* I soldi sul conto non sono un Pocket: stanno qui, in testa. */}
                          <Link
                            href={`/accounts/${root.id}`}
                            className="flex flex-wrap items-baseline gap-x-2 text-sm text-ink-secondary hover:text-ink"
                          >
                            {group.roots.length > 1 ? <span className="font-semibold">{account.name}</span> : null}
                            <span>
                              {pockets.length + inApp.length > 0
                                ? t("onAccountLine", {
                                    onAccount: formatMoney(unassigned, account.currency, locale, { compact: true }),
                                    inPockets: formatMoney(
                                      pockets.reduce((sum, pocket) => sum + pocket.balanceCents, 0) +
                                        inApp.reduce((sum, envelope) => sum + Math.max(0, envelope.availableCents), 0),
                                      account.currency,
                                      locale,
                                      { compact: true },
                                    ),
                                  })
                                : t("onAccountOnly", {
                                    onAccount: formatMoney(unassigned, account.currency, locale, { compact: true }),
                                  })}
                            </span>
                          </Link>
                          <ul className="space-y-1.5">
                            {pockets.map((pocket, index) => {
                              const envelope = realOf.get(pocket.id);
                              const budgeted = envelope ? Math.max(0, envelope.budgetedCents) : 0;
                              return (
                                <li key={pocket.id}>
                                  <PocketRow
                                    href={`/accounts/${pocket.id}`}
                                    name={pocket.name}
                                    toneIndex={index}
                                    critical={Boolean(envelope?.overspent)}
                                    amount={formatMoney(pocket.balanceCents, pocket.currency, locale, { compact: true })}
                                    detail={
                                      envelope?.overspent
                                        ? t("rowOverspent")
                                        : t("rowSpent", { spent: plain(envelope?.spentCents ?? 0, pocket.currency) })
                                    }
                                  />
                                </li>
                              );
                            })}
                            {inApp.map((envelope) => (
                              <li key={envelope.id}>
                                <PocketRow
                                  href={`/envelopes/${envelope.id}`}
                                  name={envelope.name}
                                  toneIndex={envelope.color}
                                  critical={envelope.overspent}
                                  amount={formatMoney(envelope.availableCents, envelope.accountCurrency, locale, { compact: true })}
                                  detail={
                                    envelope.overspent
                                      ? t("rowOverspent")
                                      : t("rowSpent", { spent: plain(envelope.spentCents, envelope.accountCurrency) })
                                  }
                                />
                              </li>
                            ))}
                          </ul>
                          {canWrite ? (
                            <Link
                              href={`/accounts/new?parent=${root.id}`}
                              className="inline-flex items-center rounded-chip border border-dashed border-border-strong px-3.5 py-2 text-sm text-ink-muted hover:text-ink"
                            >
                              + {t("pocket")}
                            </Link>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              );
            })}
          </div>

          {canWrite ? (
            <div className="hidden lg:block">
              <BalancesPanel
                accounts={accounts
                  .filter((account) => !fromBank(account.id))
                  .map((account) => ({
                    id: account.id,
                    name: account.name,
                    currency: account.currency,
                    balanceCents: account.balanceCents,
                    balanceDate: account.balanceDate,
                    institutionName: account.institutionName,
                    parentId: account.parentId,
                    isDefault: account.isDefault,
                    parentName: account.parentId ? (byAccount.get(account.parentId)?.name ?? null) : null,
                  }))}
                locale={locale}
                today={now}
                onlyUnlinked={connectionOf.size > 0}
                limit={5}
              />
              {isCurrent && liveEnvelopes.length > 1 ? (
                <div className="mt-4">
                  <MoveForm envelopes={liveEnvelopes} locale={locale} date={localDay} />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** Una riga di Pocket: il nome, quanto ha speso nel mese, quanto resta. */
function PocketRow({
  href,
  name,
  toneIndex,
  critical,
  amount,
  detail,
}: {
  href: string;
  name: string;
  toneIndex: number;
  critical: boolean;
  amount: string;
  detail: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "flex items-center gap-3 rounded-xl px-3 py-2.5 hover:opacity-90",
        critical ? "bg-critical-soft" : "bg-surface-2",
      )}
    >
      <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", pocketTone(toneIndex))} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-ink">{name}</span>
        <span className={cn("block truncate text-xs", critical ? "text-critical" : "text-ink-muted")}>{detail}</span>
      </span>
      <span className={cn("tabular shrink-0 text-right font-bold", critical ? "text-critical" : "text-ink")}>{amount}</span>
    </Link>
  );
}
