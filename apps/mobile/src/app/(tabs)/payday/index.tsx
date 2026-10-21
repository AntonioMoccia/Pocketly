/**
 * Ripartizione: l'entrata aperta da riprendere, l'avvio di una nuova, le
 * entrate accumulate in un Pocket e lo storico. Come la pagina del sito.
 * `?split=<id>` conferma una ripartizione rapida appena chiusa.
 */
import { useState } from "react";
import { View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import { formatDate } from "@pocketly/domain/date";
import { useAccounts, useIncomes, useOpenPayday, useRefreshAll } from "@/data/queries";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import { Picker } from "@/components/picker";
import {
  Badge,
  Button,
  Card,
  Divider,
  Empty,
  ErrorView,
  ListRow,
  Loading,
  Notice,
  Screen,
  Section,
  Text,
} from "@/components/ui";

export default function PaydayScreen() {
  const t = useTranslations("payday");
  const { split } = useLocalSearchParams<{ split?: string }>();
  const { locale, canWrite } = useMe();

  const open = useOpenPayday();
  const incomes = useIncomes();
  const accounts = useAccounts();
  const refresh = useRefreshAll();
  const [pocketId, setPocketId] = useState<string | null>(null);

  const header = <Stack.Screen options={{ title: t("title") }} />;

  const failed = open.error ?? incomes.error;
  if (failed && !(open.data !== undefined && incomes.data)) {
    return (
      <>
        {header}
        <ErrorView error={failed} onRetry={refresh} />
      </>
    );
  }
  if (open.data === undefined || !incomes.data) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }

  const payday = open.data;
  const money = (cents: number, currency: string) =>
    formatMoney(cents, currency, locale, { compact: true });

  // Pocket dove si accumulano le entrate piccole: quelli con un saldo, tolti
  // i Principali, che sono il conto stesso.
  const list = accounts.data ?? [];
  const byId = new Map(list.map((account) => [account.id, account]));
  const mainName = (account: (typeof list)[number]) =>
    account.parentId ? (byId.get(account.parentId)?.name ?? account.name) : account.name;
  const pockets = list.filter(
    (account) => account.parentId && !account.isDefault && account.balanceCents > 0,
  );
  const chosenPocket = pocketId ?? pockets[0]?.id ?? null;

  return (
    <>
      {header}
      <Screen refreshing={open.isRefetching || incomes.isRefetching} onRefresh={refresh}>
        <Text tone="secondary">{t("subtitle")}</Text>

        {split ? (
          <Notice
            tone="good"
            title={t("quickDone")}
            action={
              <Button
                title={t("quickDoneOpen")}
                variant="secondary"
                size="sm"
                onPress={() => router.push(`/payday/${split}` as Href)}
                style={{ alignSelf: "flex-start" }}
              />
            }
          >
            {t("quickDoneDesc")}
          </Notice>
        ) : null}

        {payday ? (
          <Card tone="accent">
            <Text variant="eyebrow" tone="accent">
              {t("openNow")}
            </Text>
            <Text variant="heading" numeric>
              {`${money(payday.amountCents, payday.currency)} · ${formatDate(payday.date, locale)}`}
            </Text>
            <Text variant="small" tone="secondary">
              {t("unassignedInline", { amount: money(payday.plan.unassignedCents, payday.currency) })}
            </Text>
            <Button title={t("resume")} onPress={() => router.push(`/payday/${payday.id}` as Href)} />
          </Card>
        ) : null}

        {/* Come sul sito: il viewer vede lo storico ma non avvia ripartizioni. */}
        {canWrite ? (
          <Card>
            <View style={{ gap: 2 }}>
              <Text variant="subheading">{t("step1")}</Text>
              <Text variant="small" tone="secondary">
                {t("step1Desc")}
              </Text>
            </View>
            <Button
              title={t("start")}
              variant={payday ? "secondary" : "primary"}
              onPress={() => router.push("/payday/new" as Href)}
            />
          </Card>
        ) : null}

        {canWrite && pockets.length > 0 ? (
          <Card>
            <View style={{ gap: 2 }}>
              <Text variant="subheading">{t("accumulate")}</Text>
              <Text variant="small" tone="secondary">
                {t("accumulateDesc")}
              </Text>
            </View>
            <Picker
              label={t("accumulatePocket")}
              value={chosenPocket}
              options={pockets.map((account) => ({
                value: account.id,
                label: account.name,
                detail: formatMoney(account.balanceCents, account.currency, locale),
                group: mainName(account),
              }))}
              onChange={setPocketId}
            />
            <Button
              title={t("accumulateSplit")}
              variant="secondary"
              disabled={!chosenPocket}
              onPress={() => router.push(`/payday/new?pocket=${chosenPocket}` as Href)}
            />
          </Card>
        ) : null}

        <Section
          title={t("history")}
          action={
            <Button
              title={t("manageTemplates")}
              variant="ghost"
              size="sm"
              onPress={() => router.push("/more/templates" as Href)}
            />
          }
        >
          <Card style={{ paddingVertical: space.xs, gap: 0 }}>
            {incomes.data.length === 0 ? (
              <Empty title={t("historyEmpty")} description={t("historyEmptyDesc")} />
            ) : (
              incomes.data.map((income, index) => (
                <View key={income.id}>
                  {index > 0 ? <Divider /> : null}
                  <ListRow
                    title={formatDate(income.date, locale)}
                    subtitle={[
                      t(`kinds.${income.kind}`),
                      t("linesDone", { done: income.doneCount, total: income.lineCount }),
                      income.note,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    right={
                      <View style={{ alignItems: "flex-end", gap: 4 }}>
                        <Text numeric style={{ fontWeight: "700" }}>
                          {money(income.amount, income.currency)}
                        </Text>
                        <Badge
                          label={income.closedAt ? t("closed") : t("open")}
                          tone={income.closedAt ? "good" : "warning"}
                        />
                      </View>
                    }
                    onPress={() => router.push(`/payday/${income.id}` as Href)}
                  />
                </View>
              ))
            )}
          </Card>
        </Section>
      </Screen>
    </>
  );
}
