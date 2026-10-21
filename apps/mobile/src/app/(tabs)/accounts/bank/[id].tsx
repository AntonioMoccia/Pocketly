/**
 * Una banca collegata: stato del consenso, conti trovati e a quale conto di
 * Pocketly e abbinato ciascuno, aggiornamento, rinnovo e scollegamento.
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { formatDate } from "@pocketly/domain/date";
import { useAccounts, useAction, useBankConnection, useRefreshAll } from "@/data/queries";
import { api, isNotFound } from "@/lib/api";
import { connectBank } from "@/lib/bank-connect";
import { useMe } from "@/lib/session";
import { Picker } from "@/components/picker";
import { SyncNowCard } from "@/components/bank-sync";
import {
  Badge,
  Button,
  Card,
  Divider,
  Empty,
  ErrorView,
  Loading,
  Notice,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

const CREATE = "__new__";

export default function BankConnectionScreen() {
  const { id, linked } = useLocalSearchParams<{ id: string; linked?: string }>();
  const t = useTranslations("bank");
  const tCommon = useTranslations("common");
  const me = useMe();
  const message = useErrorMessage();
  const refresh = useRefreshAll();
  const connection = useBankConnection(id);
  const accounts = useAccounts();
  const [renewing, setRenewing] = useState(false);

  const disconnect = useAction(() => api.delete(`/bank/connections/${encodeURIComponent(id)}`));

  if (connection.error && !connection.data) {
    return isNotFound(connection.error) ? (
      <Empty title={tCommon("empty")} />
    ) : (
      <ErrorView error={connection.error} onRetry={refresh} />
    );
  }
  if (!connection.data || !accounts.data) return <Loading />;

  const row = connection.data;
  // Conti principali e Pocket; il Principale no: si aggiorna col suo conto.
  const byId = new Map(accounts.data.map((account) => [account.id, account]));
  const linkable = accounts.data
    .filter((account) => !account.isDefault && !account.archived)
    .map((account) => ({
      id: account.id,
      currency: account.currency,
      name: account.parentId ? `${byId.get(account.parentId)?.name ?? "?"} · ${account.name}` : account.name,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const unlinked = row.accounts.filter((account) => !account.accountId).length;

  async function renew() {
    setRenewing(true);
    try {
      const outcome = await connectBank({
        aspspName: row.aspspName,
        country: row.aspspCountry,
        language: me.locale,
        replacesConnectionId: row.id,
      });
      if (outcome.status === "ok") {
        refresh();
        router.replace(`/accounts/bank/${outcome.connectionId}?linked=1` as Href);
      } else if (outcome.status === "denied") {
        Alert.alert(t("renew"), t("callbackErrors.denied"));
      }
    } catch (error) {
      Alert.alert(t("renew"), message(error));
    } finally {
      setRenewing(false);
    }
  }

  function confirmDisconnect() {
    Alert.alert(row.aspspName, t("disconnectQuestion"), [
      { text: tCommon("cancel"), style: "cancel" },
      {
        text: t("disconnect"),
        style: "destructive",
        onPress: async () => {
          try {
            await disconnect.mutateAsync(undefined);
            router.dismissTo("/accounts" as Href);
          } catch (error) {
            Alert.alert(message(error));
          }
        },
      },
    ]);
  }

  const statusBadge =
    row.consent === "expired" || row.status === "expired" ? (
      <Badge label={t("statusExpired")} tone="critical" />
    ) : row.status === "error" ? (
      <Badge label={t("statusError")} tone="critical" />
    ) : row.consent === "expiring" ? (
      <Badge label={t("statusExpiring")} tone="warning" />
    ) : (
      <Badge label={t("statusOk")} tone="good" />
    );

  return (
    <>
      <Stack.Screen options={{ title: row.aspspName, headerLargeTitleEnabled: false }} />
      <Screen refreshing={connection.isRefetching} onRefresh={refresh}>
        <View style={{ gap: 4 }}>
          <Text variant="small" tone="muted">
            {t("connectionEyebrow")}
          </Text>
          <Text variant="title">{row.aspspName}</Text>
          {row.consentValidUntil ? (
            <Text variant="small" tone="secondary">
              {t("consentUntil", { date: formatDate(row.consentValidUntil.slice(0, 10), me.locale) })}
            </Text>
          ) : null}
          <View style={{ flexDirection: "row" }}>{statusBadge}</View>
        </View>

        {linked && unlinked > 0 ? <Notice tone="good">{t("linkedIntro")}</Notice> : null}

        {row.consent === "expired" || row.consent === "expiring" ? (
          <Notice
            tone={row.consent === "expired" ? "critical" : "warning"}
            title={row.consent === "expired" ? t("consentExpiredTitle") : t("consentExpiringTitle")}
          >
            {row.consent === "expired" ? t("consentExpiredDesc") : t("consentExpiringDesc")}
          </Notice>
        ) : null}

        <Card style={{ gap: 0 }}>
          <Text variant="heading">{t("accountsFound")}</Text>
          <Text variant="small" tone="secondary" style={{ paddingTop: 4, paddingBottom: 8 }}>
            {t("linkHelp")}
          </Text>
          {row.accounts.map((bankAccount, index) => (
            <View key={bankAccount.id} style={{ gap: 8, paddingVertical: 12 }}>
              {index > 0 ? <Divider /> : null}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: "600" }}>{bankAccount.name ?? t("unnamedAccount")}</Text>
                  <Text variant="caption" tone="muted">
                    {[bankAccount.ibanMasked, bankAccount.currency].filter(Boolean).join(" · ")}
                    {bankAccount.lastSyncedAt
                      ? ` · ${t("syncedOn", { date: formatDate(bankAccount.lastSyncedAt.slice(0, 10), me.locale) })}`
                      : ""}
                  </Text>
                </View>
                {bankAccount.accountId ? (
                  <Badge tone="good" label={`→ ${bankAccount.accountName ?? ""}`} />
                ) : (
                  <Badge tone="warning" label={t("notLinked")} />
                )}
              </View>
              {me.canWrite ? (
                <LinkAccountRow
                  // Dopo il salvataggio la riga riparte dall'abbinamento nuovo, come il form del sito.
                  key={bankAccount.accountId ?? ""}
                  bankAccountId={bankAccount.id}
                  current={bankAccount.accountId}
                  options={linkable
                    .filter((account) => account.currency === bankAccount.currency)
                    .map((account) => ({ value: account.id, label: account.name }))}
                />
              ) : null}
            </View>
          ))}
        </Card>

        {me.canWrite && row.status === "active" ? <SyncNowCard connectionId={row.id} /> : null}

        {me.isOwner ? (
          <View style={{ gap: 8 }}>
            <Button title={t("renew")} variant="secondary" loading={renewing} onPress={() => void renew()} />
            <Button title={t("disconnect")} variant="ghost" onPress={confirmDisconnect} />
          </View>
        ) : null}
      </Screen>
    </>
  );
}

/**
 * Abbina un conto della banca a un conto di Pocketly, o ne crea uno nuovo.
 * Come `LinkAccountForm` del sito: si sceglie e poi si preme "Salva".
 */
function LinkAccountRow({
  bankAccountId,
  current,
  options,
}: {
  bankAccountId: string;
  current: string | null;
  options: { value: string; label: string }[];
}) {
  const t = useTranslations("bank");
  const message = useErrorMessage();
  // "" = non abbinare, come l'opzione vuota del sito.
  const [target, setTarget] = useState<string>(current ?? "");
  const [error, setError] = useState<string | null>(null);
  const link = useAction((value: string) =>
    api.post(
      `/bank/accounts/${encodeURIComponent(bankAccountId)}/link`,
      value === CREATE ? { create: true } : { accountId: value === "" ? null : value },
    ),
  );

  return (
    <View style={{ gap: 8 }}>
      <Picker
        value={target === "" ? null : target}
        allowNone
        noneLabel={t("doNotLink")}
        disabled={link.isPending}
        options={[...options, { value: CREATE, label: t("createAccount") }]}
        onChange={(value) => setTarget(value ?? "")}
      />
      <Button
        title={t("saveLink")}
        size="sm"
        variant="secondary"
        style={{ alignSelf: "flex-start" }}
        loading={link.isPending}
        disabled={link.isPending}
        onPress={() => {
          setError(null);
          link.mutate(target, { onError: (failure) => setError(message(failure)) });
        }}
      />
      {error ? (
        <Text variant="small" tone="critical" style={{ fontWeight: "600" }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
