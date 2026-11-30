import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { accountHistory, getAccount, listAccounts, listInstitutions } from "@/data/accounts";
import { listMembers } from "@/data/household";
import { ratesForDate } from "@/data/fx";
import { totalWithChildren } from "@pocketly/domain/networth";
import { formatMoney } from "@pocketly/domain/money";
import { formatDate, today } from "@pocketly/domain/date";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  LinkButton,
  PageHeader,
  Table,
  TableWrap,
  Td,
  Th,
} from "@/components/ui";
import { AccountForm } from "../account-form";
import { AccountBankLink } from "./bank-link";
import { listTransactions } from "@/data/transactions";
import { cn, pocketDot } from "@/components/ui";
import { coverageFor, listEnvelopes } from "@/data/envelopes";
import { EnvelopeBar } from "@/components/charts";
import { CoverPanel } from "../../envelopes/[id]/cover-panel";
import { LeftoverForm } from "../../envelopes/[id]/leftover-form";
import { archiveAccountAction, deleteAccountAction } from "@/app/actions/accounts";
import { ConfirmButton } from "@/components/confirm-button";

export const dynamic = "force-dynamic";

export default async function AccountDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ bank?: string; connect?: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("accounts");
  const tCommon = await getTranslations("common");
  const { id } = await params;
  const { bank: justConnected, connect } = await searchParams;
  // Come nell'app: al viewer non si mostrano i comandi di scrittura.
  const canWrite = context.role !== "viewer";

  const account = await getAccount(id);
  if (!account) notFound();

  const [accounts, institutions, members, history, rates, accountMovements, envelopes] = await Promise.all([
    listAccounts({ includeArchived: true }),
    listInstitutions(),
    listMembers(),
    accountHistory(id),
    ratesForDate(today()),
    // Ultimi movimenti del conto, Pocket compresi.
    listTransactions({ accountId: id, limit: 12 }),
    listEnvelopes(),
  ]);

  // Il budget del Pocket: la sua busta reale. Pocket e busta sono la stessa
  // cosa vista da due lati, qui si mostrano insieme.
  const budget = envelopes.find((envelope) => envelope.kind === "real" && envelope.accountId === id) ?? null;
  const [budgetMovements, coverage] = await Promise.all([
    budget ? listTransactions({ envelopeId: budget.id, limit: 12 }) : Promise.resolve([]),
    budget?.overspent ? coverageFor(budget.id) : Promise.resolve(null),
  ]);
  // Solo quello assegnato o spostato nel mese: il riporto dei mesi prima non
  // ha senso per un Pocket il cui saldo arriva dalla banca.
  const assignedThisMonth = budget ? budget.assignedCents + budget.movedInCents - budget.movedOutCents : 0;

  // Movimenti del conto piu le spese assegnate al Pocket ma pagate dal conto
  // (i Pocket virtuali vivono di queste).
  // Solo movimenti della stessa banca: il Pocket stesso o il suo conto
  // principale (i Pocket virtuali). Una spesa pagata da un'altra banca e
  // assegnata a questo Pocket resta fuori.
  const family = new Set([id, account.parentId ?? id]);
  const seenMovement = new Set<string>();
  const movements = [...accountMovements, ...budgetMovements.filter((row) => family.has(row.accountId))]
    .filter((row) => (seenMovement.has(row.id) ? false : (seenMovement.add(row.id), true)))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12);

  // Un conto principale non ha saldo suo: si vede il totale dei Pocket e la
  // loro lista. Lo storico dei saldi sta sul singolo Pocket.
  const isContainer = !account.parentId;
  const children = accounts.filter((row) => row.parentId === id && !row.archived);
  const total = totalWithChildren(accounts, id, context.household.baseCurrency, rates);
  const parent = account.parentId ? accounts.find((row) => row.id === account.parentId) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={parent ? parent.name : (account.institutionName ?? undefined)}
        title={account.name}
        description={
          isContainer
            ? t("pocketsCount", { count: children.filter((row) => !row.isDefault).length })
            : account.isDefault
              ? t("defaultPocketHelp")
              : undefined
        }
        actions={
          account.archived ? (
            <Badge tone="warning">{tCommon("archived")}</Badge>
          ) : account.isDefault ? (
            <Badge>{t("defaultPocket")}</Badge>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-sm text-ink-secondary">
            {isContainer ? t("accountTotal") : t("ownBalance")}
          </p>
          <p className="tabular mt-1 text-2xl font-extrabold text-ink">
            {formatMoney(account.balanceCents, account.currency, context.locale)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {isContainer
              ? t("accountTotalHelp")
              : account.balanceDate
                ? t("balanceAt", { date: formatDate(account.balanceDate, context.locale) })
                : t("noBalance")}
          </p>
        </Card>

        {isContainer && account.currency !== context.household.baseCurrency ? (
          <Card className="p-5">
            <p className="text-sm text-ink-secondary">{t("accountTotalInBase")}</p>
            <p className="tabular mt-1 text-2xl font-extrabold text-ink">
              {formatMoney(total, context.household.baseCurrency, context.locale)}
            </p>
          </Card>
        ) : null}

        <Card className="p-5">
          <p className="text-sm text-ink-secondary">{t("category")}</p>
          <p className="mt-1 font-semibold text-ink">{t(`categories.${account.category}`)}</p>
          <p className="mt-1 text-xs text-ink-muted">
            {account.liquid ? t("liquidYes") : t("liquidNo")}
          </p>
        </Card>
      </div>

      {budget && !account.isDefault ? (
        <Card className="p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-sm text-ink-secondary">{t("budgetAssigned")}</p>
              <p className="tabular mt-1 text-xl font-extrabold text-ink">
                {formatMoney(assignedThisMonth, budget.accountCurrency, context.locale)}
              </p>
            </div>
            <div>
              <p className="text-sm text-ink-secondary">{t("budgetSpent")}</p>
              <p className="tabular mt-1 text-xl font-extrabold text-ink">
                {formatMoney(budget.spentCents, budget.accountCurrency, context.locale)}
              </p>
            </div>
            <div>
              <p className="text-sm text-ink-secondary">{t("budgetAvailable")}</p>
              <p className={cn("tabular mt-1 text-xl font-extrabold", budget.overspent ? "text-critical" : "text-ink")}>
                {formatMoney(budget.availableCents, budget.accountCurrency, context.locale)}
              </p>
            </div>
          </div>
          <EnvelopeBar className="mt-4" spent={budget.spentCents} assigned={Math.max(0, assignedThisMonth)} />
          {budget.overspent ? (
            <p className="mt-3 text-sm font-medium text-critical">{t("budgetOverspent")}</p>
          ) : null}
        </Card>
      ) : null}

      {budget && !account.isDefault ? (
        <LeftoverForm
          envelope={{
            id: budget.id,
            name: budget.name,
            kind: budget.kind,
            accountId: budget.accountId,
            color: budget.color,
            leftoverPolicy: budget.leftoverPolicy,
            sweepToEnvelopeId: budget.sweepToEnvelopeId,
          }}
          options={envelopes
            .filter((envelope) => !envelope.archived)
            .map((envelope) => ({ id: envelope.id, name: envelope.name, mainAccountName: envelope.mainAccountName }))}
          canWrite={canWrite}
        />
      ) : null}

      {budget?.overspent && coverage && canWrite ? (
        <CoverPanel
          envelope={{
            id: budget.id,
            name: budget.name,
            overspentByCents: budget.overspentByCents,
            currency: budget.accountCurrency,
          }}
          options={coverage.options.map((option) => ({
            envelopeId: option.envelopeId,
            name: option.name,
            availableCents: option.availableCents,
            kind: option.kind,
            needsTransfer: option.needsTransfer,
            discouraged: option.discouraged,
          }))}
          locale={context.locale}
        />
      ) : null}

      <AccountBankLink
        account={{
          id: account.id,
          name: account.name,
          parentId: account.parentId,
          currency: account.currency,
          isDefault: account.isDefault,
          virtual: account.virtual,
          archived: account.archived,
        }}
        locale={context.locale}
        role={context.role}
        justConnected={Boolean(justConnected)}
        askConnect={connect === "1"}
        pockets={children
          .filter((row) => !row.isDefault)
          .map((row) => ({ id: row.id, name: row.name }))}
      />

      <Card>
        <CardHeader>
          <CardTitle>{t("movements")}</CardTitle>
          {movements.length > 0 ? (
            <Link href={`/transactions?account=${id}`} className="text-sm font-semibold text-accent hover:underline">
              {t("allMovements")}
            </Link>
          ) : null}
        </CardHeader>
        <CardBody>
          {movements.length === 0 ? (
            <p className="text-sm text-ink-muted">{t("noMovements")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {movements.map((row) => {
                const income = row.amount > 0;
                const onPocket = row.accountId !== id;
                return (
                  <li key={row.id}>
                    <Link
                      href={`/transactions/${row.id}`}
                      className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-surface-2"
                    >
                      <span className="w-12 shrink-0 text-xs text-ink-muted">
                        {new Intl.DateTimeFormat(context.locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(
                          new Date(`${row.date}T00:00:00Z`),
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-ink">{row.description}</span>
                        <span className="flex min-w-0 items-center gap-1.5 truncate text-xs text-ink-muted">
                          {row.envelopeName ? (
                            <span
                              aria-hidden="true"
                              className={cn("size-2 shrink-0 rounded-full", pocketDot(row.envelopeColor ?? 0))}
                            />
                          ) : null}
                          {[
                            row.transferGroupId ? t("movementTransfer") : (row.categoryName ?? t("movementUncategorized")),
                            onPocket ? row.accountName : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "tabular shrink-0 font-semibold",
                          row.transferGroupId ? "text-ink-muted" : income ? "text-good" : "text-ink",
                        )}
                      >
                        {formatMoney(row.amount, row.currency, context.locale, { showSign: income })}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      {isContainer ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("pockets")}</CardTitle>
            {canWrite ? (
              <LinkButton href={`/accounts/new?parent=${id}`} variant="secondary">
                {t("newPocket")}
              </LinkButton>
            ) : null}
          </CardHeader>
          <CardBody>
            <TableWrap>
              <Table>
                <thead>
                  <tr>
                    <Th>{t("name")}</Th>
                    <Th className="text-right">{tCommon("amount")}</Th>
                    <Th>{t("updated")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {children.map((row) => (
                    <tr key={row.id}>
                      <Td>
                        <Link href={`/accounts/${row.id}`} className="font-medium text-ink hover:underline">
                          {row.name}
                        </Link>
                        {row.isDefault ? (
                          <span className="ml-2 text-xs text-ink-muted">{t("defaultPocket")}</span>
                        ) : null}
                      </Td>
                      <Td className="tabular text-right font-semibold">
                        {formatMoney(row.balanceCents, row.currency, context.locale)}
                      </Td>
                      <Td className="text-ink-muted">
                        {row.balanceDate ? formatDate(row.balanceDate, context.locale) : t("neverUpdated")}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("history")}</CardTitle>
          </CardHeader>
          <CardBody>
            {history.length === 0 ? (
              <p className="text-sm text-ink-muted">{t("historyEmpty")}</p>
            ) : (
              <TableWrap>
                <Table>
                  <thead>
                    <tr>
                      <Th>{tCommon("date")}</Th>
                      <Th className="text-right">{tCommon("amount")}</Th>
                      <Th>{t("source")}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row) => (
                      <tr key={row.id}>
                        <Td>{formatDate(row.date, context.locale)}</Td>
                        <Td className="tabular text-right font-semibold">
                          {formatMoney(row.amount, row.currency.trim(), context.locale)}
                        </Td>
                        <Td className="text-ink-muted">{t(`sources.${row.source}`)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
            )}
          </CardBody>
        </Card>
      )}

      {canWrite ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-ink">{t("edit")}</h2>
          <AccountForm
            account={{
              id: account.id,
              name: account.name,
              type: account.type,
              category: account.category,
              currency: account.currency,
              liquid: account.liquid,
              parentId: account.parentId,
              isDefault: account.isDefault,
              institutionId: account.institutionId,
              ownerUserId: account.ownerUserId,
              note: account.note,
            }}
            parents={accounts
              .filter((row) => !row.parentId && row.id !== id)
              .map((row) => ({ id: row.id, name: row.name, currency: row.currency }))}
            institutions={institutions.map((row) => ({ id: row.id, name: row.name }))}
            members={members.map((member) => ({ id: member.userId, name: member.name }))}
            baseCurrency={context.household.baseCurrency}
            onDone="/accounts"
          />
        </section>
      ) : null}

      {account.isDefault || !canWrite ? null : (
        <div className="flex flex-wrap gap-2">
          <form action={archiveAccountAction}>
            <input type="hidden" name="accountId" value={id} />
            <input type="hidden" name="archived" value={account.archived ? "false" : "true"} />
            <Button type="submit" variant="outline">
              {account.archived ? tCommon("restore") : tCommon("archive")}
            </Button>
          </form>
          <ConfirmButton
            action={deleteAccountAction}
            label={tCommon("delete")}
            question={tCommon("deleteQuestion")}
            confirmLabel={tCommon("delete")}
            cancelLabel={tCommon("cancel")}
          >
            <input type="hidden" name="accountId" value={id} />
          </ConfirmButton>
        </div>
      )}
      <p className="text-xs text-ink-muted">
        {account.isDefault
          ? t("defaultPocketLockedHelp")
          : isContainer
            ? t("archiveContainerHelp")
            : t("archiveHelp")}
      </p>
    </div>
  );
}
