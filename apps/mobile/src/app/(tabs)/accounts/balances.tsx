/**
 * "Aggiorna saldi": come la pagina del sito su telefono. I conti collegati
 * alla banca si aggiornano da soli (con il loro Principale e i Pocket
 * virtuali): qui restano gli altri.
 */
import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { today } from "@pocketly/domain/date";
import { useAccounts, useBankConnections, useRefreshAll } from "@/data/queries";
import { useMe } from "@/lib/session";
import { ErrorView, Loading, Notice, Screen } from "@/components/ui";
import { BalancesPanel } from "@/components/balances-panel";

export default function BalancesScreen() {
  const t = useTranslations("balances");
  const me = useMe();
  const refresh = useRefreshAll();
  const accounts = useAccounts();
  const connections = useBankConnections();

  if (accounts.error && !accounts.data) return <ErrorView error={accounts.error} onRetry={refresh} />;
  if (!accounts.data) return <Loading />;

  const all = accounts.data;
  const byId = new Map(all.map((account) => [account.id, account]));
  const linkedIds = new Set(
    (connections.data ?? []).flatMap((connection) =>
      connection.accounts.flatMap((bankAccount) => (bankAccount.accountId ? [bankAccount.accountId] : [])),
    ),
  );
  const fromBank = (accountId: string) => {
    if (linkedIds.has(accountId)) return true;
    const account = byId.get(accountId);
    return Boolean(
      account?.parentId && (account.isDefault || account.virtual) && linkedIds.has(account.parentId),
    );
  };
  const excluded = new Set(all.filter((account) => fromBank(account.id)).map((account) => account.id));
  const automatic = all.filter((account) => linkedIds.has(account.id)).map((account) => account.name);

  return (
    <>
      <Stack.Screen options={{ title: t("title"), headerLargeTitleEnabled: false }} />
      <Screen refreshing={accounts.isRefetching} onRefresh={refresh}>
        {automatic.length > 0 ? (
          <Notice tone="good">{t("automaticNote", { names: automatic.join(", ") })}</Notice>
        ) : null}
        <BalancesPanel
          accounts={all}
          excludeIds={excluded}
          onlyUnlinked={linkedIds.size > 0}
          locale={me.locale}
          today={today(me.household.timezone)}
        />
      </Screen>
    </>
  );
}
