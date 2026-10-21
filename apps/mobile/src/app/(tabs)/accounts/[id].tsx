/**
 * Un conto o un Pocket: saldo, budget del mese (Pocket e busta sono la stessa
 * cosa), collegamento bancario, movimenti, Pocket o storico dei saldi. Come
 * la pagina del sito; la modifica si apre a parte (`/accounts/new?id=`).
 *
 * `?bank=<connessione>` arriva dal ritorno della banca, `?connect=1` da un
 * conto appena creato scegliendo "Collego la banca".
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { totalWithChildren } from "@pocketly/domain/networth";
import { formatMoney } from "@pocketly/domain/money";
import { formatDate, today } from "@pocketly/domain/date";
import {
  useAccount,
  useAccountHistory,
  useAccounts,
  useAction,
  useBankConnections,
  useBankStatus,
  useCoverage,
  useEnvelopes,
  useRates,
  useRefreshAll,
  useTransactions,
  type AccountWithBalance,
} from "@/data/queries";
import { api, isNotFound } from "@/lib/api";
import { useMe } from "@/lib/session";
import { radius, space, usePalette } from "@/lib/theme";
import {
  Badge,
  Button,
  Card,
  Divider,
  Empty,
  ErrorView,
  ListRow,
  Loading,
  Money,
  Notice,
  Progress,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";
import { MovementRow } from "@/components/movement-row";
import { Picker } from "@/components/picker";
import { CoverPanel } from "@/components/cover-panel";
import { SyncNowCard } from "@/components/bank-sync";

export default function AccountScreen() {
  const { id, bank: justConnected, connect } = useLocalSearchParams<{
    id: string;
    bank?: string;
    connect?: string;
  }>();
  const t = useTranslations("accounts");
  const tCommon = useTranslations("common");
  const me = useMe();
  const { locale, currency } = me;
  const message = useErrorMessage();
  const refresh = useRefreshAll();

  const account = useAccount(id);
  const accounts = useAccounts({ includeArchived: true });
  const history = useAccountHistory(id);
  const rates = useRates(today(me.household.timezone));
  const own = useTransactions({ accountId: id, limit: 12 });
  const envelopes = useEnvelopes();
  const budget =
    envelopes.data?.find((envelope) => envelope.kind === "real" && envelope.accountId === id) ?? null;
  const budgetMovements = useTransactions(budget ? { envelopeId: budget.id, limit: 12 } : { limit: 0 });
  const coverage = useCoverage(budget?.id ?? "", Boolean(budget?.overspent));

  const archive = useAction((archived: boolean) =>
    api.post(`/accounts/${encodeURIComponent(id)}/archive`, { archived }),
  );
  const remove = useAction(() => api.delete(`/accounts/${encodeURIComponent(id)}`));

  if (account.error && !account.data) {
    return isNotFound(account.error) ? (
      <Empty title={tCommon("empty")} />
    ) : (
      <ErrorView error={account.error} onRetry={refresh} />
    );
  }
  if (!account.data || !accounts.data) return <Loading />;

  const row = account.data;
  const all = accounts.data;
  const isContainer = !row.parentId;
  const children = all.filter((child) => child.parentId === id && !child.archived);
  const parent = row.parentId ? all.find((other) => other.id === row.parentId) : null;
  const total = totalWithChildren(all, id, currency, rates.data ?? {});
  const assignedThisMonth = budget ? budget.assignedCents + budget.movedInCents - budget.movedOutCents : 0;

  // Movimenti della stessa banca: il conto, i suoi Pocket, e le spese
  // assegnate a questo Pocket pagate dal suo conto principale.
  const family = new Set([id, row.parentId ?? id]);
  const seen = new Set<string>();
  const movements = [
    ...(own.data ?? []),
    ...(budget ? (budgetMovements.data ?? []).filter((movement) => family.has(movement.accountId)) : []),
  ]
    .filter((movement) => (seen.has(movement.id) ? false : (seen.add(movement.id), true)))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12);

  function confirmDelete() {
    Alert.alert(
      `${tCommon("delete")} · ${row.name}`,
      isContainer ? `${tCommon("deleteQuestion")} ${t("archiveContainerHelp")}` : tCommon("deleteQuestion"),
      [
        { text: tCommon("cancel"), style: "cancel" },
        {
          text: tCommon("delete"),
          style: "destructive",
          onPress: async () => {
            try {
              await remove.mutateAsync(undefined);
              // Come sul sito: dopo l'eliminazione si torna ai conti.
              router.dismissTo("/accounts" as Href);
            } catch (error) {
              Alert.alert(message(error));
            }
          },
        },
      ],
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: row.name,
          headerLargeTitleEnabled: false,
          headerRight: me.canWrite
            ? () => (
                <Button
                  title={tCommon("edit")}
                  size="sm"
                  variant="ghost"
                  onPress={() => router.push(`/accounts/new?id=${id}` as Href)}
                />
              )
            : undefined,
        }}
      />
      <Screen refreshing={account.isRefetching} onRefresh={refresh}>
        <View style={{ gap: 4 }}>
          {parent || row.institutionName ? (
            <Text variant="small" tone="muted">
              {parent ? parent.name : row.institutionName}
            </Text>
          ) : null}
          <Text variant="title">{row.name}</Text>
          {row.archived ? (
            <Badge label={tCommon("archived")} tone="warning" />
          ) : row.isDefault ? (
            <Badge label={t("defaultPocket")} />
          ) : null}
          {isContainer ? (
            <Text variant="small" tone="secondary">
              {t("pocketsCount", { count: children.filter((child) => !child.isDefault).length })}
            </Text>
          ) : row.isDefault ? (
            <Text variant="small" tone="secondary">
              {t("defaultPocketHelp")}
            </Text>
          ) : null}
        </View>

        <Card>
          <Text variant="small" tone="secondary">
            {isContainer ? t("accountTotal") : t("ownBalance")}
          </Text>
          <Money cents={row.balanceCents} currency={row.currency} locale={locale} variant="title" />
          <Text variant="caption" tone="muted">
            {isContainer
              ? t("accountTotalHelp")
              : row.balanceDate
                ? t("balanceAt", { date: formatDate(row.balanceDate, locale) })
                : t("noBalance")}
          </Text>
        </Card>

        {isContainer && row.currency !== currency ? (
          <Card>
            <Text variant="small" tone="secondary">
              {t("accountTotalInBase")}
            </Text>
            <Money cents={total ?? 0} currency={currency} locale={locale} variant="title" />
          </Card>
        ) : null}

        <Card>
          <Text variant="small" tone="secondary">
            {t("category")}
          </Text>
          <Text style={{ fontWeight: "600" }}>{t(`categories.${row.category}`)}</Text>
          <Text variant="caption" tone="muted">
            {row.liquid ? t("liquidYes") : t("liquidNo")}
          </Text>
        </Card>

        {budget && !row.isDefault ? (
          <Card>
            <View style={{ flexDirection: "row", gap: space.md }}>
              <Figure label={t("budgetAssigned")} value={formatMoney(assignedThisMonth, budget.accountCurrency, locale)} />
              <Figure label={t("budgetSpent")} value={formatMoney(budget.spentCents, budget.accountCurrency, locale)} />
              <Figure
                label={t("budgetAvailable")}
                value={formatMoney(budget.availableCents, budget.accountCurrency, locale)}
                critical={budget.overspent}
              />
            </View>
            <Progress
              ratio={assignedThisMonth > 0 ? budget.spentCents / assignedThisMonth : budget.spentCents > 0 ? 1 : 0}
              tone={budget.overspent ? "critical" : "accent"}
            />
            {budget.overspent ? (
              <Text variant="small" tone="critical">
                {t("budgetOverspent")}
              </Text>
            ) : null}
          </Card>
        ) : null}

        {budget?.overspent && coverage.data && me.canWrite ? (
          <CoverPanel
            envelope={budget}
            coverage={coverage.data}
            locale={locale}
            timeZone={me.household.timezone}
          />
        ) : null}

        {row.archived ? null : (
          <BankLinkCard
            account={row}
            pockets={children.filter((child) => !child.isDefault).map((child) => ({ id: child.id, name: child.name }))}
            justConnected={Boolean(justConnected)}
            askConnect={connect === "1"}
          />
        )}

        <Card style={{ gap: 0 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text variant="heading">{t("movements")}</Text>
            {movements.length > 0 ? (
              <Button
                title={t("allMovements")}
                variant="ghost"
                size="sm"
                onPress={() => router.push(`/transactions?account=${id}` as Href)}
              />
            ) : null}
          </View>
          {movements.length === 0 ? (
            <Text variant="small" tone="muted" style={{ paddingTop: space.sm }}>
              {t("noMovements")}
            </Text>
          ) : (
            movements.map((movement, index) => (
              <View key={movement.id}>
                {index > 0 ? <Divider /> : null}
                <MovementRow row={movement} locale={locale} showAccount={movement.accountId !== id} />
              </View>
            ))
          )}
        </Card>

        {isContainer ? (
          <Card style={{ gap: 0 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text variant="heading">{t("pockets")}</Text>
              {me.canWrite ? (
                <Button
                  title={t("newPocket")}
                  variant="ghost"
                  size="sm"
                  onPress={() => router.push(`/accounts/new?parent=${id}` as Href)}
                />
              ) : null}
            </View>
            {children.map((child, index) => (
              <View key={child.id}>
                {index > 0 ? <Divider /> : null}
                <ListRow
                  title={child.name}
                  subtitle={[
                    child.isDefault ? t("defaultPocket") : null,
                    `${t("updated")}: ${child.balanceDate ? formatDate(child.balanceDate, locale) : t("neverUpdated")}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  right={
                    <Text numeric style={{ fontWeight: "700" }}>
                      {formatMoney(child.balanceCents, child.currency, locale)}
                    </Text>
                  }
                  onPress={() => router.push(`/accounts/${child.id}` as Href)}
                />
              </View>
            ))}
          </Card>
        ) : (
          <Card style={{ gap: 0 }}>
            <Text variant="heading">{t("history")}</Text>
            {(history.data ?? []).length === 0 ? (
              <Text variant="small" tone="muted" style={{ paddingTop: space.sm }}>
                {t("historyEmpty")}
              </Text>
            ) : (
              (history.data ?? []).map((entry, index) => (
                <View key={entry.id}>
                  {index > 0 ? <Divider /> : null}
                  <ListRow
                    title={formatDate(entry.date, locale)}
                    subtitle={`${t("source")}: ${t(`sources.${entry.source}`)}`}
                    right={
                      <Text numeric style={{ fontWeight: "700" }}>
                        {formatMoney(entry.amount, entry.currency.trim(), locale)}
                      </Text>
                    }
                  />
                </View>
              ))
            )}
          </Card>
        )}

        {me.canWrite ? (
          <Button
            title={t("edit")}
            variant="secondary"
            onPress={() => router.push(`/accounts/new?id=${id}` as Href)}
          />
        ) : null}

        {me.canWrite && !row.isDefault ? (
          <View style={{ gap: space.sm }}>
            <Button
              title={row.archived ? tCommon("restore") : tCommon("archive")}
              variant="secondary"
              loading={archive.isPending}
              onPress={() =>
                archive.mutate(!row.archived, { onError: (error) => Alert.alert(message(error)) })
              }
            />
            <Button title={tCommon("delete")} variant="ghost" onPress={confirmDelete} />
          </View>
        ) : null}
        <Text variant="caption" tone="muted">
          {row.isDefault
            ? t("defaultPocketLockedHelp")
            : isContainer
              ? t("archiveContainerHelp")
              : t("archiveHelp")}
        </Text>
      </Screen>
    </>
  );
}

function Figure({ label, value, critical }: { label: string; value: string; critical?: boolean }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text variant="caption" tone="secondary">
        {label}
      </Text>
      <Text numeric tone={critical ? "critical" : "ink"} style={{ fontWeight: "800" }}>
        {value}
      </Text>
    </View>
  );
}

const normalize = (value: string) => value.trim().toLocaleLowerCase();

/**
 * Collegamento bancario del conto, come `AccountBankLink` del sito: da dove
 * arrivano saldo e movimenti. Si sceglie un conto bancario gia autorizzato,
 * o si collega una banca nuova e si torna qui.
 */
function BankLinkCard({
  account,
  pockets,
  justConnected,
  askConnect,
}: {
  account: AccountWithBalance;
  /** Pocket del conto (escluso il Principale), per abbinare quelli della banca. */
  pockets: { id: string; name: string }[];
  justConnected: boolean;
  /** Appena creato scegliendo "Collego la banca": la sezione si mette in evidenza. */
  askConnect: boolean;
}) {
  const t = useTranslations("bank");
  const me = useMe();
  const message = useErrorMessage();
  const status = useBankStatus();
  const connections = useBankConnections();

  const detach = useAction((bankAccountId: string) =>
    api.post(`/bank/accounts/${encodeURIComponent(bankAccountId)}/link`, { accountId: null }),
  );

  if (!status.data || !connections.data) return null;
  const enabled = status.data.enabled;
  const list = connections.data;

  const linked = list.flatMap((connection) =>
    connection.accounts
      .filter((bankAccount) => bankAccount.accountId === account.id)
      .map((bankAccount) => ({ connection, bankAccount })),
  )[0];
  const available = list
    .filter((connection) => connection.status === "active")
    .flatMap((connection) =>
      connection.accounts
        .filter((bankAccount) => !bankAccount.accountId && bankAccount.currency === account.currency)
        .map((bankAccount) => ({
          id: bankAccount.id,
          name: bankAccount.name ?? "",
          label: `${connection.aspspName} · ${bankAccount.name ?? bankAccount.ibanMasked ?? "—"}`,
        })),
    );

  // Proposta: un Pocket con lo stesso nome, o per un conto principale il
  // conto corrente nella sua valuta. Si puo sempre cambiare.
  const suggested =
    available.find((option) => normalize(option.name) === normalize(account.name)) ??
    (account.parentId
      ? undefined
      : available.find((option) => normalize(option.name) === normalize(`Conto ${account.currency}`)));
  const options = suggested
    ? [suggested, ...available.filter((option) => option.id !== suggested.id)]
    : available;

  // Pocket della banca: gli altri conti della stessa connessione e valuta.
  const pocketIds = new Set(pockets.map((pocket) => pocket.id));
  const takenPockets = new Set(
    list.flatMap((connection) => connection.accounts.flatMap((row) => (row.accountId ? [row.accountId] : []))),
  );
  const bankPockets: BankPocketRow[] =
    linked && !account.parentId
      ? linked.connection.accounts
          .filter((row) => row.id !== linked.bankAccount.id && row.currency === account.currency)
          .filter((row) => !row.accountId || pocketIds.has(row.accountId))
          .map((row) => {
            const sameName = pockets.find(
              (pocket) => normalize(pocket.name) === normalize(row.name ?? "") && !takenPockets.has(pocket.id),
            );
            return {
              bankAccountId: row.id,
              name: row.name ?? row.ibanMasked ?? "—",
              suggested: sameName?.id ?? "__new__",
              linkedTo: row.accountId,
            };
          })
      : [];

  const consentBadge = linked ? (
    <Badge
      tone={
        linked.connection.consent === "expired"
          ? "critical"
          : linked.connection.consent === "expiring"
            ? "warning"
            : "good"
      }
      label={
        linked.connection.consent === "expired"
          ? t("statusExpired")
          : linked.connection.consent === "expiring"
            ? t("statusExpiring")
            : t("statusOk")
      }
    />
  ) : null;

  return (
    <Card tone={askConnect && !linked ? "accent" : "plain"}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <Text variant="heading" style={{ flexShrink: 1 }}>
          {t("accountSection")}
        </Text>
        {consentBadge}
      </View>

      {account.isDefault ? (
        <Text variant="small" tone="muted">
          {t("defaultPocketLinked")}
        </Text>
      ) : account.virtual && !linked ? (
        <Text variant="small" tone="muted">
          {t("virtualPocketNote")}
        </Text>
      ) : linked ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: "600" }}>
                {linked.connection.aspspName} · {linked.bankAccount.name ?? linked.bankAccount.ibanMasked}
              </Text>
              <Text variant="caption" tone="muted">
                {linked.bankAccount.lastSyncedAt
                  ? t("syncedOn", { date: formatDate(linked.bankAccount.lastSyncedAt.slice(0, 10), me.locale) })
                  : t("neverSynced")}
              </Text>
            </View>
            {me.canWrite ? (
              <Button
                title={t("detach")}
                variant="ghost"
                size="sm"
                loading={detach.isPending}
                onPress={() =>
                  detach.mutate(linked.bankAccount.id, { onError: (error) => Alert.alert(message(error)) })
                }
              />
            ) : null}
          </View>
          {linked.connection.consent === "expired" ? (
            <Notice
              tone="critical"
              action={
                <Button
                  title={t("renew")}
                  size="sm"
                  variant="secondary"
                  onPress={() => router.push(`/accounts/bank/${linked.connection.id}` as Href)}
                />
              }
            >
              {t("consentExpiredDesc")}
            </Notice>
          ) : null}
          {bankPockets.length > 0 ? (
            <BankPockets
              mainAccountId={account.id}
              currency={account.currency}
              rows={bankPockets}
              canWrite={me.canWrite}
              pockets={pockets.filter(
                (pocket) =>
                  !takenPockets.has(pocket.id) || bankPockets.some((row) => row.linkedTo === pocket.id),
              )}
            />
          ) : null}
          {me.canWrite && linked.connection.status === "active" ? (
            <SyncNowCard connectionId={linked.connection.id} />
          ) : null}
        </>
      ) : !enabled ? (
        <View style={{ gap: space.sm }}>
          <Text variant="small" tone="muted">
            {t("cardDisabled")}
          </Text>
          <Button
            title={t("setup")}
            variant="ghost"
            size="sm"
            style={{ alignSelf: "flex-start" }}
            onPress={() => router.push("/accounts/bank/new" as Href)}
          />
        </View>
      ) : (
        <>
          {justConnected ? <Notice tone="good">{t("pickAfterConsent")}</Notice> : null}
          <Text variant="small" tone="muted">
            {askConnect ? t("askConnectIntro") : t("accountNotLinked")}
          </Text>
          {me.canWrite && options.length > 0 ? (
            <AttachBank accountId={account.id} options={options} />
          ) : null}
          {me.isOwner ? (
            <Button
              title={available.length > 0 ? t("connectAnother") : t("connect")}
              variant="secondary"
              size="sm"
              style={{ alignSelf: "flex-start" }}
              onPress={() => router.push(`/accounts/bank/new?account=${account.id}` as Href)}
            />
          ) : null}
        </>
      )}
    </Card>
  );
}

/** Sceglie quale conto bancario gia autorizzato aggiorna questo conto. */
function AttachBank({
  accountId,
  options,
}: {
  accountId: string;
  options: { id: string; label: string }[];
}) {
  const t = useTranslations("bank");
  const message = useErrorMessage();
  const [selected, setSelected] = useState<string | null>(options[0]?.id ?? null);
  const value = options.some((option) => option.id === selected) ? selected : (options[0]?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const attach = useAction((bankAccountId: string) =>
    api.post(`/bank/accounts/${encodeURIComponent(bankAccountId)}/link`, { accountId }),
  );

  return (
    <View style={{ gap: space.sm }}>
      <Picker
        label={t("linkTo")}
        value={value}
        options={options.map((option) => ({ value: option.id, label: option.label }))}
        onChange={setSelected}
      />
      <Button
        title={t("attach")}
        size="sm"
        style={{ alignSelf: "flex-start" }}
        disabled={!value || attach.isPending}
        onPress={() => {
          if (!value) return;
          setError(null);
          attach.mutate(value, { onError: (failure) => setError(message(failure)) });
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

type BankPocketRow = {
  bankAccountId: string;
  name: string;
  /** Proposta: un Pocket esistente, "__new__" per crearlo, "" per lasciarlo. */
  suggested: string;
  /** Gia abbinato a questo Pocket di Pocketly. */
  linkedTo: string | null;
};

/**
 * I Pocket della banca (Revolut li espone come conti) accanto ai Pocket del
 * conto: per ognuno l'abbinamento proposto, e un salvataggio solo. Come
 * `BankPocketsForm` del sito.
 */
function BankPockets({
  mainAccountId,
  currency,
  rows,
  pockets,
  canWrite,
}: {
  mainAccountId: string;
  currency: string;
  rows: BankPocketRow[];
  pockets: { id: string; name: string }[];
  canWrite: boolean;
}) {
  const t = useTranslations("bank");
  const palette = usePalette();
  const message = useErrorMessage();
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<{ tone: "good" | "critical"; text: string } | null>(null);
  const pendingCount = rows.filter((row) => !row.linkedTo).length;
  const choiceOf = (row: BankPocketRow) => choices[row.bankAccountId] ?? row.suggested;

  const link = useAction(async () => {
    let linked = 0;
    for (const row of rows) {
      if (row.linkedTo) continue;
      const choice = choiceOf(row);
      if (choice === "") continue;
      let accountId = choice;
      if (choice === "__new__") {
        const created = await api.post<{ id: string }>("/accounts", {
          name: row.name.trim().slice(0, 80) || "Pocket",
          type: "pocket",
          category: "pocket",
          currency,
          liquid: true,
          parentId: mainAccountId,
          institutionId: null,
          ownerUserId: null,
          note: null,
          initialBalance: null,
        });
        accountId = created.id;
      }
      await api.post(`/bank/accounts/${encodeURIComponent(row.bankAccountId)}/link`, { accountId });
      linked += 1;
    }
    return linked;
  });

  async function submit() {
    setStatus(null);
    try {
      const count = await link.mutateAsync(undefined);
      setChoices({});
      setStatus({ tone: "good", text: t("pocketsLinked", { count }) });
    } catch (error) {
      setStatus({ tone: "critical", text: message(error) });
    }
  }

  return (
    <View
      style={{
        gap: space.sm,
        padding: space.lg,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: palette.border,
      }}
    >
      <View style={{ gap: 2 }}>
        <Text style={{ fontWeight: "600" }}>{t("bankPocketsTitle")}</Text>
        <Text variant="caption" tone="muted">
          {t("bankPocketsDesc")}
        </Text>
      </View>
      {canWrite ? (
        <>
          {rows.map((row, index) => (
            <View key={row.bankAccountId} style={{ gap: space.sm }}>
              {index > 0 ? <Divider /> : null}
              <Text style={{ fontWeight: "500" }} numberOfLines={1}>
                {row.name}
              </Text>
              {row.linkedTo ? (
                <Badge
                  tone="good"
                  label={`→ ${pockets.find((pocket) => pocket.id === row.linkedTo)?.name ?? t("linked")}`}
                />
              ) : (
                <Picker
                  label={t("pocketFor", { name: row.name })}
                  value={choiceOf(row) || null}
                  allowNone
                  noneLabel={t("doNotLink")}
                  options={[
                    { value: "__new__", label: t("createAsPocket", { name: row.name }) },
                    ...pockets.map((pocket) => ({ value: pocket.id, label: `→ ${pocket.name}` })),
                  ]}
                  onChange={(value) => setChoices((prev) => ({ ...prev, [row.bankAccountId]: value ?? "" }))}
                />
              )}
            </View>
          ))}
          {status ? (
            <Text variant="small" tone={status.tone} style={{ fontWeight: "600" }}>
              {status.text}
            </Text>
          ) : null}
          {pendingCount > 0 ? (
            <Button
              title={link.isPending ? t("linking") : t("linkPockets", { count: pendingCount })}
              disabled={link.isPending}
              onPress={() => void submit()}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}
