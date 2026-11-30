import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { listAccounts, listInstitutions } from "@/data/accounts";
import { listEnvelopes } from "@/data/envelopes";
import { listMembers } from "@/data/household";
import { bankEnabled, listBankConnections } from "@/data/bank";
import { PageHeader } from "@/components/ui";
import { AccountForm } from "../account-form";
import { PocketForm } from "./pocket-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nuovo conto" };

export default async function NewAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ parent?: string; full?: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("accounts");
  const { parent, full } = await searchParams;

  const [accounts, institutions, members] = await Promise.all([
    listAccounts(),
    listInstitutions(),
    listMembers(),
  ]);

  // Un Pocket sotto un conto: il modulo corto, con la sola scelta che conta.
  // Il modulo completo resta a un clic, per chi vuole decidere tipo e categoria.
  const container = parent ? accounts.find((account) => account.id === parent && !account.parentId) : undefined;
  if (container && !full) {
    const [envelopes, connections] = await Promise.all([
      listEnvelopes(),
      (await bankEnabled()) ? listBankConnections() : Promise.resolve([]),
    ]);
    // Un conto collegato legge i saldi dei suoi Pocket dalla banca.
    const linked = connections.flatMap((connection) => connection.accounts.map((row) => row.accountId));
    return (
      <div className="max-w-xl space-y-5">
        <PageHeader
          title={t("newPocketIn", { account: container.name })}
          description={t("newPocketDesc")}
        />
        <PocketForm
          parent={{
            id: container.id,
            name: container.name,
            currency: container.currency.trim(),
            linked: linked.includes(container.id),
          }}
          envelopes={envelopes
            .filter((envelope) => !envelope.archived)
            .map((envelope) => ({ id: envelope.id, name: envelope.name, mainAccountName: envelope.mainAccountName }))}
        />
        <p className="text-sm text-ink-secondary">
          <Link href={`/accounts/new?parent=${container.id}&full=1`} className="font-semibold text-accent hover:underline">
            {t("pocketFullForm")}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-xl space-y-5">
      <PageHeader title={parent ? t("newPocket") : t("new")} description={t("newDesc")} />
      <AccountForm
        parents={accounts
          .filter((account) => !account.parentId)
          .map((account) => ({ id: account.id, name: account.name, currency: account.currency }))}
        institutions={institutions.map((row) => ({ id: row.id, name: row.name }))}
        members={members.map((member) => ({ id: member.userId, name: member.name }))}
        baseCurrency={context.household.baseCurrency}
        defaultParentId={parent}
        onDone="/accounts"
      />
    </div>
  );
}
