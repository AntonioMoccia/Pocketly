import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { listAccounts } from "@/data/accounts";
import { listBankConnections } from "@/data/bank";
import { accountConsistency } from "@/data/envelopes";
import { ratesForDate } from "@/data/fx";
import { buildAccountTree, totalWithChildren } from "@pocketly/domain/networth";
import { formatMoney, toMajor } from "@pocketly/domain/money";
import { daysBetween, today } from "@pocketly/domain/date";
import { Alert, Button, Card, EmptyState, LinkButton, PageHeader, cn, pocketTone } from "@/components/ui";
import { renewBankConnectionAction } from "@/app/actions/bank";
import { BalancesPanel } from "./balances-panel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Conti e Pocket" };

const STALE_DAYS = 35;

export default async function AccountsPage() {
  const context = await requireContext();
  const t = await getTranslations("accounts");
  const tBank = await getTranslations("bank");
  const { household, locale } = context;
  // Come nell'app: il viewer vede tutto ma non trova i comandi di scrittura.
  const canWrite = context.role !== "viewer";
  const now = today();

  const [accounts, rates, checks, connections] = await Promise.all([
    listAccounts(),
    ratesForDate(now),
    accountConsistency(),
    listBankConnections(),
  ]);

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

                  <ul className="mt-4 space-y-3 sm:pl-13">
                    {group.roots.map((root) => {
                      const account = byAccount.get(root.id)!;
                      const children = root.children.map((child) => byAccount.get(child.id)!);
                      const mainPocket = children.find((child) => child.isDefault);
                      const pockets = children.filter((child) => !child.isDefault);
                      // Con dei Pocket, la riga del conto e il suo saldo principale.
                      const label =
                        pockets.length > 0
                          ? group.roots.length > 1
                            ? `${account.name} · ${t("mainBalance")}`
                            : t("mainBalance")
                          : account.name;
                      const amount =
                        pockets.length > 0 && mainPocket ? mainPocket.balanceCents : account.balanceCents;

                      return (
                        <li key={root.id} className="space-y-2.5">
                          <Link
                            href={`/accounts/${root.id}`}
                            className="-mx-1 flex items-baseline justify-between gap-3 rounded-xl px-1 py-0.5 hover:bg-surface-2"
                          >
                            <span className="min-w-0 truncate text-ink">
                              {label}
                              {account.category === "investments" ? (
                                <span className="text-xs text-ink-muted"> · {t("marketValue")}</span>
                              ) : null}
                            </span>
                            <span className="tabular shrink-0 text-ink">
                              {formatMoney(amount, account.currency, locale, { compact: true })}
                            </span>
                          </Link>

                          {/* "+ Pocket" anche sotto un conto che non ne ha ancora: e da qui
                              che si crea il primo. */}
                          {pockets.length > 0 || canWrite ? (
                            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                              {pockets.map((pocket, index) => (
                                <li key={pocket.id}>
                                  <Link
                                    href={`/accounts/${pocket.id}`}
                                    title={connectionOf.get(pocket.id)?.aspspName}
                                    className={cn(
                                      "flex items-center justify-between gap-2 rounded-chip px-3.5 py-2.5 text-sm",
                                      pocketTone(index),
                                    )}
                                  >
                                    <span className="min-w-0 truncate">{pocket.name}</span>
                                    <span className="tabular shrink-0 font-bold">
                                      {plain(pocket.balanceCents, pocket.currency)}
                                    </span>
                                  </Link>
                                </li>
                              ))}
                              {canWrite ? (
                                <li>
                                  <Link
                                    href={`/accounts/new?parent=${root.id}`}
                                    className="flex h-full items-center justify-center rounded-chip border border-dashed border-border-strong px-3.5 py-2.5 text-sm text-ink-muted hover:text-ink"
                                  >
                                    + {t("pocket")}
                                  </Link>
                                </li>
                              ) : null}
                            </ul>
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
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
