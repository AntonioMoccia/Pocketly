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
import { budgetMonthParam, overspentEnvelopes, parseBudgetMonth, shiftBudgetMonth } from "@pocketly/domain/budget";
import { Alert, Button, Card, EmptyState, LinkButton, PageHeader, cn, pocketTone } from "@/components/ui";
import { renewBankConnectionAction } from "@/app/actions/bank";
import { BalancesPanel } from "./balances-panel";
import { EnvelopeBar } from "@/components/charts";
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
  const overspent = overspentEnvelopes(liveEnvelopes);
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
        eyebrow={t("summary", { institutions: groups.size, accounts: accounts.length })}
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

      {accounts.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card className="p-4">
            <p className="text-sm text-ink-secondary">{t("tileNetWorth")}</p>
            <p className="tabular mt-1 text-2xl font-extrabold text-ink">
              {formatMoney(netWorth.totalCents, household.baseCurrency, locale, { compact: true })}
            </p>
          </Card>
          {overspent.length > 0 ? (
            <Link
              href={overspent[0]!.kind === "real" ? `/accounts/${overspent[0]!.accountId}` : `/envelopes/${overspent[0]!.id}`}
              className="rounded-card bg-critical-soft p-4 hover:opacity-90"
            >
              <p className="text-sm text-ink-secondary">{t("tileToCover")}</p>
              <p className="tabular mt-1 text-2xl font-extrabold text-critical">
                {formatMoney(
                  overspent.reduce((sum, envelope) => sum + envelope.overspentByCents, 0),
                  household.baseCurrency,
                  locale,
                  { compact: true },
                )}
              </p>
              <p className="text-sm font-semibold text-critical">
                {overspent.map((envelope) => envelope.name).join(", ")} · {t("tileCover")}
              </p>
            </Link>
          ) : (
            <Card className="p-4">
              <p className="text-sm text-ink-secondary">{t("tileToCover")}</p>
              <p className="mt-1 text-2xl font-extrabold text-good">0</p>
              <p className="text-sm text-ink-secondary">{tBudget("allGood")}</p>
            </Card>
          )}
          <Link href="/accounts/balances" className="rounded-card bg-surface-2 p-4 hover:bg-surface-3">
            <p className="text-sm text-ink-secondary">{t("tileStale")}</p>
            <p className="mt-1 text-2xl font-extrabold text-ink">{stale.length}</p>
            <p className="text-sm font-semibold text-accent">{t("updateShort")}</p>
          </Link>
        </div>
      ) : null}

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
                          {group.roots.length > 1 ? (
                            <p className="text-sm font-semibold text-ink-secondary">{account.name}</p>
                          ) : null}
                          <ul className="space-y-1.5">
                            {pockets.map((pocket, index) => {
                              const envelope = realOf.get(pocket.id);
                              const budgeted = envelope ? Math.max(0, envelope.budgetedCents) : 0;
                              return (
                                <li key={pocket.id}>
                                  <PocketRow
                                    href={`/accounts/${pocket.id}`}
                                    name={pocket.name}
                                    tag={t("tagInBank")}
                                    dashed={false}
                                    toneIndex={index}
                                    critical={Boolean(envelope?.overspent)}
                                    amount={formatMoney(pocket.balanceCents, pocket.currency, locale, { compact: true })}
                                    detail={
                                      envelope && (budgeted > 0 || envelope.spentCents > 0)
                                        ? t("rowSpentOf", {
                                            spent: plain(envelope.spentCents, pocket.currency),
                                            budgeted: plain(budgeted, pocket.currency),
                                          })
                                        : envelope?.leftoverPolicy === "accumulate"
                                          ? t("rowAccumulates")
                                          : t("rowNoSpending")
                                    }
                                    bar={envelope ? { spent: envelope.spentCents, assigned: budgeted } : null}
                                  />
                                </li>
                              );
                            })}
                            {inApp.map((envelope) => (
                              <li key={envelope.id}>
                                <PocketRow
                                  href={`/envelopes/${envelope.id}`}
                                  name={envelope.name}
                                  tag={t("tagInApp")}
                                  dashed
                                  toneIndex={envelope.color}
                                  critical={envelope.overspent}
                                  amount={formatMoney(envelope.availableCents, envelope.accountCurrency, locale, { compact: true })}
                                  detail={t("rowSpentOf", {
                                    spent: plain(envelope.spentCents, envelope.accountCurrency),
                                    budgeted: plain(Math.max(0, envelope.budgetedCents), envelope.accountCurrency),
                                  })}
                                  bar={{ spent: envelope.spentCents, assigned: Math.max(0, envelope.budgetedCents) }}
                                />
                              </li>
                            ))}
                            <li>
                              <Link
                                href={`/accounts/${root.id}`}
                                className="flex items-baseline justify-between gap-3 rounded-xl px-3 py-2 text-ink-secondary hover:bg-surface-2"
                              >
                                <span className="min-w-0 truncate">
                                  {t("mainBalance")}
                                  {account.category === "investments" ? (
                                    <span className="text-xs text-ink-muted"> · {t("marketValue")}</span>
                                  ) : (
                                    <span className="text-xs text-ink-muted"> · {t("rowUnassignedHint")}</span>
                                  )}
                                </span>
                                <span className="tabular shrink-0 font-semibold">
                                  {formatMoney(unassigned, account.currency, locale, { compact: true })}
                                </span>
                              </Link>
                            </li>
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

/** Una riga di Pocket: nome e dove sta, quanto ne resta, la barra del mese. */
function PocketRow({
  href,
  name,
  tag,
  dashed,
  toneIndex,
  critical,
  amount,
  detail,
  bar,
}: {
  href: string;
  name: string;
  tag: string;
  dashed: boolean;
  toneIndex: number;
  critical: boolean;
  amount: string;
  detail: string;
  bar: { spent: number; assigned: number } | null;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2.5 hover:opacity-90",
        critical ? "bg-critical-soft" : "bg-surface-2",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[4px]", pocketTone(toneIndex))} />
        <span className="truncate font-semibold text-ink">{name}</span>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold text-ink-secondary",
            dashed ? "border border-dashed border-border-strong" : "bg-surface-1",
          )}
        >
          {tag}
        </span>
      </span>
      <span className="hidden min-w-0 sm:block">
        {bar ? <EnvelopeBar spent={bar.spent} assigned={bar.assigned} /> : null}
        <span className="mt-1 block truncate text-xs text-ink-muted">{detail}</span>
      </span>
      <span className={cn("tabular text-right font-bold", critical ? "text-critical" : "text-ink")}>{amount}</span>
    </Link>
  );
}
