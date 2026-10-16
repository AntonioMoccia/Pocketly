import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { listAccounts } from "@/data/accounts";
import { listBankConnections } from "@/data/bank";
import { today } from "@pocketly/domain/date";
import { Alert, PageHeader } from "@/components/ui";
import { BalancesPanel } from "../balances-panel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Aggiorna saldi" };

/** Su telefono l'aggiornamento saldi e una pagina a se, non un pannello. */
export default async function BalancesPage() {
  const context = await requireContext();
  const t = await getTranslations("balances");
  const [accounts, connections] = await Promise.all([listAccounts(), listBankConnections()]);
  const byId = new Map(accounts.map((account) => [account.id, account]));

  // I conti collegati alla banca si aggiornano da soli: qui restano gli altri.
  const linkedIds = new Set(
    connections.flatMap((connection) =>
      connection.accounts.flatMap((bankAccount) => (bankAccount.accountId ? [bankAccount.accountId] : [])),
    ),
  );
  const fromBank = (id: string) => {
    if (linkedIds.has(id)) return true;
    const account = byId.get(id);
    return Boolean(
      account?.parentId && (account.isDefault || account.virtual) && linkedIds.has(account.parentId),
    );
  };
  const automatic = accounts.filter((account) => linkedIds.has(account.id)).map((account) => account.name);

  return (
    <div className="space-y-5">
      <PageHeader title={t("title")} description={t("subtitle")} />
      {automatic.length > 0 ? (
        <Alert tone="good">{t("automaticNote", { names: automatic.join(", ") })}</Alert>
      ) : null}
      <BalancesPanel
        compact
        onlyUnlinked={linkedIds.size > 0}
        locale={context.locale}
        today={today()}
        accounts={accounts.filter((account) => !fromBank(account.id)).map((account) => ({
          id: account.id,
          name: account.name,
          currency: account.currency,
          balanceCents: account.balanceCents,
          balanceDate: account.balanceDate,
          institutionName: account.institutionName,
          parentId: account.parentId,
          isDefault: account.isDefault,
          parentName: account.parentId ? (byId.get(account.parentId)?.name ?? null) : null,
        }))}
      />
    </div>
  );
}
