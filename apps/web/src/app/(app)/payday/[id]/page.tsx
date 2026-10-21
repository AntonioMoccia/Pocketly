import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { getPayday } from "@/data/payday";
import { listEnvelopes } from "@/data/envelopes";
import { listAccounts } from "@/data/accounts";
import { listTemplates } from "@/data/templates";
import { listBankConnections } from "@/data/bank";
import { formatDate, today } from "@pocketly/domain/date";
import { PaydayWizard } from "./wizard";

export const dynamic = "force-dynamic";

export default async function PaydayDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("payday");
  const { id } = await params;
  const { step } = await searchParams;

  const payday = await getPayday(id);
  if (!payday) notFound();

  const [envelopes, accounts, templates, connections] = await Promise.all([
    listEnvelopes(),
    listAccounts(),
    listTemplates(),
    listBankConnections(),
  ]);

  // Il passo Saldi serve solo per i conti che non si aggiornano dalla banca.
  const linked = new Set(
    connections.flatMap((connection) =>
      connection.accounts.flatMap((bankAccount) => (bankAccount.accountId ? [bankAccount.accountId] : [])),
    ),
  );
  const accountRow = new Map(accounts.map((account) => [account.id, account]));
  const fromBank = (accountId: string) => {
    const account = accountRow.get(accountId);
    if (linked.has(accountId)) return true;
    return Boolean(account?.parentId && (account.isDefault || account.virtual) && linked.has(account.parentId));
  };
  const envelopeAccount = new Map(envelopes.map((envelope) => [envelope.id, envelope.accountId]));
  const needsBalances = payday.allocations.some((line) => {
    const accountId = line.envelopeId ? envelopeAccount.get(line.envelopeId) : undefined;
    return accountId ? !fromBank(accountId) : false;
  });

  const byId = new Map(accounts.map((account) => [account.id, account]));

  return (
    <PaydayWizard
      step={Number(step ?? "2")}
      locale={context.locale}
      today={today()}
      title={t("titleFor", {
        month: new Intl.DateTimeFormat(context.locale, {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(`${payday.date}T00:00:00Z`)),
      })}
      dateLabel={formatDate(payday.date, context.locale)}
      templateName={templates.find((template) => template.id === payday.templateId)?.name ?? null}
      needsBalances={needsBalances}
      canWrite={context.role !== "viewer"}
      payday={{
        id: payday.id,
        date: payday.date,
        amountCents: payday.amountCents,
        currency: payday.currency,
        accountId: payday.accountId,
        closed: payday.closedAt !== null,
        unassignedCents: payday.plan.unassignedCents,
        assignedCents: payday.plan.assignedCents,
        canClose: payday.canClose,
        lines: payday.allocations.map((line) => ({
          id: line.id,
          label: line.label,
          kind: line.kind,
          envelopeId: line.envelopeId,
          plannedCents: line.plannedCents,
          actualCents: line.actualCents,
          done: line.done,
          percentBps: line.percentBps,
          percentBasis: line.percentBasis,
          priority: line.priority,
        })),
      }}
      envelopes={envelopes.map((envelope) => ({
        id: envelope.id,
        name: envelope.name,
        kind: envelope.kind,
        color: envelope.color,
        accountId: envelope.accountId,
        accountName: envelope.accountName,
        mainAccountName: envelope.mainAccountName,
      }))}
      accounts={accounts.map((account) => ({
        id: account.id,
        name: account.name,
        currency: account.currency,
        balanceCents: account.balanceCents,
        balanceDate: account.balanceDate,
        institutionName: account.institutionName,
        parentId: account.parentId,
        isDefault: account.isDefault,
        virtual: account.virtual,
        parentName: account.parentId ? (byId.get(account.parentId)?.name ?? null) : null,
      }))}
    />
  );
}
