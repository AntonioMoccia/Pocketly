/**
 * Conti e Pocket: una scheda per istituto, con l'origine dei dati (banca,
 * CSV, manuale), il saldo principale e i Pocket. Come la pagina del sito.
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { router, Stack, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { buildAccountTree, totalWithChildren } from "@pocketly/domain/networth";
import { formatMoney } from "@pocketly/domain/money";
import { daysBetween, today } from "@pocketly/domain/date";
import {
  useAccounts,
  useBankConnections,
  useConsistency,
  useRates,
  useRefreshAll,
  type AccountWithBalance,
  type BankConnectionRow,
} from "@/data/queries";
import { connectBank } from "@/lib/bank-connect";
import { useMe } from "@/lib/session";
import { pocketTone, radius, space } from "@/lib/theme";
import {
  Button,
  Card,
  Divider,
  Empty,
  ErrorView,
  ListRow,
  Loading,
  Notice,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

const STALE_DAYS = 35;

export default function AccountsScreen() {
  const t = useTranslations("accounts");
  const tBank = useTranslations("bank");
  const me = useMe();
  const { locale, currency } = me;
  const now = today(me.household.timezone);

  const accounts = useAccounts();
  const rates = useRates(now);
  const checks = useConsistency();
  const connections = useBankConnections();
  const refresh = useRefreshAll();
  const message = useErrorMessage();
  // L'ora di riferimento per "2 ore fa" e i giorni al rinnovo: si fissa al
  // montaggio e si aggiorna col "tira per aggiornare".
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [renewing, setRenewing] = useState<string | null>(null);

  function reload() {
    setNowMs(Date.now());
    refresh();
  }

  /** Rinnovo diretto, come sul sito: stessa banca, nuova connessione al posto della vecchia. */
  async function renew(connection: BankConnectionRow) {
    setRenewing(connection.id);
    try {
      const outcome = await connectBank({
        aspspName: connection.aspspName,
        country: connection.aspspCountry,
        language: locale,
        replacesConnectionId: connection.id,
      });
      if (outcome.status === "ok") {
        refresh();
        router.push(`/accounts/bank/${outcome.connectionId}?linked=1` as Href);
      } else if (outcome.status === "denied") {
        Alert.alert(tBank("connectTitle"), tBank("callbackErrors.denied"));
      }
    } catch (error) {
      Alert.alert(tBank("connectTitle"), message(error));
    } finally {
      setRenewing(null);
    }
  }

  if (accounts.error && !accounts.data) return <ErrorView error={accounts.error} onRetry={reload} />;
  if (!accounts.data) return <Loading />;

  const list = accounts.data;
  const byAccount = new Map(list.map((account) => [account.id, account]));
  const connectionOf = new Map<string, BankConnectionRow>();
  for (const connection of connections.data ?? []) {
    for (const bankAccount of connection.accounts) {
      if (bankAccount.accountId) connectionOf.set(bankAccount.accountId, connection);
    }
  }
  const fromBank = (accountId: string) => {
    if (connectionOf.has(accountId)) return true;
    const account = byAccount.get(accountId);
    return Boolean(
      account?.parentId && (account.isDefault || account.virtual) && connectionOf.has(account.parentId),
    );
  };

  const roots = buildAccountTree(list);
  type Group = { key: string; name: string; roots: typeof roots; lastUpdate: string | null };
  const groups = new Map<string, Group>();
  for (const root of roots) {
    const account = byAccount.get(root.id)!;
    const key = account.institutionId ?? `__${root.id}`;
    const group = groups.get(key) ?? {
      key,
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
  const sinceIso = (iso: string) => {
    const minutes = Math.round((nowMs - Date.parse(iso)) / 60_000);
    if (minutes < 60) return relative.format(-Math.max(1, minutes), "minute");
    const hours = Math.round(minutes / 60);
    if (hours < 24) return relative.format(-hours, "hour");
    return relative.format(-Math.round(hours / 24), "day");
  };
  const sourceLine = (group: Group) => {
    const ids = group.roots.flatMap((root) => [root.id, ...root.children.map((child) => child.id)]);
    const connection = ids.map((id) => connectionOf.get(id)).find(Boolean);
    if (connection) {
      const virtualPockets = ids.some((id) => byAccount.get(id)?.virtual);
      const when = connection.lastSyncAt
        ? t("sourceUpdated", { when: sinceIso(connection.lastSyncAt) })
        : tBank("neverSynced");
      return virtualPockets
        ? `${t("sourceLinked")} · ${t("sourcePocketsVirtual")} · ${when}`
        : `${t("sourceLinked")} · ${when}`;
    }
    const csv = ids.some((id) => byAccount.get(id)?.balanceSource === "csv");
    const label = csv ? t("sourceCsv") : t("sourceManual");
    return group.lastUpdate
      ? `${label} · ${relative.format(-daysBetween(group.lastUpdate, now), "day")}`
      : `${label} · ${t("neverUpdated")}`;
  };

  const expiring = (connections.data ?? []).filter(
    (connection) => connection.consent === "expiring" || connection.consent === "expired",
  );
  const inconsistent = (checks.data ?? []).filter((check) => check.overAssigned);
  const stale = list.filter(
    (account) =>
      account.parentId &&
      !fromBank(account.id) &&
      (!account.balanceDate || daysBetween(account.balanceDate, now) > STALE_DAYS),
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t("title"),
          headerRight: me.canWrite
            ? () => (
                <Button
                  title={t("new")}
                  size="sm"
                  variant="ghost"
                  onPress={() => router.push("/accounts/new" as Href)}
                />
              )
            : undefined,
        }}
      />
      <Screen refreshing={accounts.isRefetching} onRefresh={reload}>
        <Text variant="small" tone="muted">
          {t("summary", { institutions: groups.size, accounts: list.length })}
        </Text>

        {expiring.map((connection) => (
          <Notice
            key={connection.id}
            tone={connection.consent === "expired" ? "critical" : "warning"}
            title={connection.aspspName}
            action={
              me.isOwner ? (
                <Button
                  title={t("renewNow")}
                  size="sm"
                  variant="secondary"
                  loading={renewing === connection.id}
                  disabled={renewing !== null}
                  onPress={() => void renew(connection)}
                />
              ) : null
            }
          >
            {connection.consent === "expired"
              ? t("consentExpiredBanner")
              : t("consentExpiringBanner", {
                  days: connection.consentValidUntil
                    ? Math.max(
                        0,
                        Math.ceil((Date.parse(connection.consentValidUntil) - nowMs) / 86_400_000),
                      )
                    : 0,
                })}
          </Notice>
        ))}

        {inconsistent.length > 0 ? (
          <Notice tone="warning" title={t("inconsistentTitle", { count: inconsistent.length })}>
            {inconsistent
              .map((check) =>
                t("inconsistentDetail", {
                  account: check.accountName,
                  envelopes: formatMoney(check.envelopesCents, check.currency, locale, { compact: true }),
                  balance: formatMoney(check.balanceCents, check.currency, locale, { compact: true }),
                }),
              )
              .join(" · ")}
          </Notice>
        ) : null}

        {stale.length > 0 ? (
          <Notice
            tone="warning"
            title={t("staleTitle", { count: stale.length })}
            action={
              me.canWrite ? (
                <Button
                  title={t("updateShort")}
                  size="sm"
                  variant="secondary"
                  onPress={() => router.push("/accounts/balances" as Href)}
                />
              ) : null
            }
          >
            {t("staleDesc", { days: STALE_DAYS })}
          </Notice>
        ) : null}

        {list.length === 0 ? (
          <Empty
            title={t("empty")}
            description={t("emptyDesc")}
            action={
              me.canWrite ? (
                <Button title={t("new")} onPress={() => router.push("/accounts/new" as Href)} />
              ) : null
            }
          />
        ) : (
          [...groups.values()].map((group) => {
            const total = group.roots.reduce(
              (sum, root) => sum + (totalWithChildren(list, root.id, currency, rates.data ?? {}) ?? 0),
              0,
            );
            const tone = pocketTone(group.key);
            return (
              <Card key={group.key} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 14,
                      backgroundColor: tone.bg,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: tone.ink, fontWeight: "800" }}>
                      {group.name.slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="subheading" numberOfLines={1}>
                      {group.name}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {sourceLine(group)}
                    </Text>
                  </View>
                  <Text variant="heading" numeric>
                    {formatMoney(total, currency, locale, { compact: true })}
                  </Text>
                </View>
                {group.roots.map((root) => (
                  <RootBlock
                    key={root.id}
                    account={byAccount.get(root.id)!}
                    pocketsOf={root.children.map((child) => byAccount.get(child.id)!)}
                    many={group.roots.length > 1}
                    locale={locale}
                    canWrite={me.canWrite}
                  />
                ))}
              </Card>
            );
          })
        )}

        {me.canWrite && list.length > 0 ? (
          <Button
            title={t("updateBalances")}
            variant="secondary"
            onPress={() => router.push("/accounts/balances" as Href)}
          />
        ) : null}
      </Screen>
    </>
  );
}

function RootBlock({
  account,
  pocketsOf: children,
  many,
  locale,
  canWrite,
}: {
  account: AccountWithBalance;
  pocketsOf: AccountWithBalance[];
  many: boolean;
  locale: string;
  canWrite: boolean;
}) {
  const t = useTranslations("accounts");
  const main = children.find((child) => child.isDefault);
  const pockets = children.filter((child) => !child.isDefault);
  const label =
    pockets.length > 0 ? (many ? `${account.name} · ${t("mainBalance")}` : t("mainBalance")) : account.name;
  const amount = pockets.length > 0 && main ? main.balanceCents : account.balanceCents;

  return (
    <View style={{ gap: space.sm }}>
      <Divider />
      <ListRow
        title={label}
        subtitle={account.category === "investments" ? t("marketValue") : undefined}
        right={
          <Text numeric style={{ fontWeight: "700" }}>
            {formatMoney(amount, account.currency, locale, { compact: true })}
          </Text>
        }
        onPress={() => router.push(`/accounts/${account.id}` as Href)}
      />
      {pockets.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
          {pockets.map((pocket) => {
            const tone = pocketTone(pocket.id);
            return (
              <Card
                key={pocket.id}
                onPress={() => router.push(`/accounts/${pocket.id}` as Href)}
                style={{
                  backgroundColor: tone.bg,
                  borderColor: "transparent",
                  borderRadius: radius.field,
                  padding: space.md,
                  gap: 2,
                  flexBasis: "47%",
                  flexGrow: 1,
                }}
              >
                <Text variant="small" style={{ color: tone.ink }} numberOfLines={1}>
                  {pocket.name}
                </Text>
                <Text numeric style={{ color: tone.ink, fontWeight: "800" }}>
                  {formatMoney(pocket.balanceCents, pocket.currency, locale, { compact: true })}
                </Text>
              </Card>
            );
          })}
          {canWrite ? (
            <Card
              onPress={() => router.push(`/accounts/new?parent=${account.id}` as Href)}
              style={{
                borderStyle: "dashed",
                borderRadius: radius.field,
                padding: space.md,
                flexBasis: "47%",
                flexGrow: 1,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text variant="small" tone="muted">
                + {t("pocket")}
              </Text>
            </Card>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
