/**
 * Un movimento: categoria, Pocket, regola proposta, esclusione dai conteggi.
 * Se e un'uscita da categorizzare fa parte della coda guidata: "Salva e
 * prossimo" porta al successivo. Un'entrata vera si ripartisce da qui.
 */
import { View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { useRefreshAll, useTransaction, useTransactions } from "@/data/queries";
import { isNotFound } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import { Button, Card, Empty, ErrorView, Loading, Screen, Text } from "@/components/ui";
import { CategorizeForm } from "@/components/categorize-form";
import { finishCategorizeQueue } from "@/data/flows";

export default function TransactionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTranslations("transactions");
  const tPayday = useTranslations("payday");
  const tCommon = useTranslations("common");
  const { canWrite } = useMe();
  const refresh = useRefreshAll();

  const transaction = useTransaction(id);
  const pending = useTransactions({ uncategorized: true, limit: 200 });

  const header = <Stack.Screen options={{ title: t("title"), headerLargeTitleEnabled: false }} />;

  if (transaction.error && !transaction.data) {
    return (
      <>
        {header}
        {isNotFound(transaction.error) ? (
          <Empty title={tCommon("empty")} />
        ) : (
          <ErrorView error={transaction.error} onRetry={refresh} />
        )}
      </>
    );
  }
  if (!transaction.data) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }

  const row = transaction.data;
  // La coda guidata: solo uscite. Le entrate si ripartiscono, i giroconti no.
  const queue = (pending.data ?? []).filter(
    (item) => item.id !== id && item.amount < 0 && !item.transferGroupId && !item.ignored,
  );
  const inQueue = row.categoryId === null && row.amount < 0;
  const nextId = inQueue ? (queue[0]?.id ?? null) : null;
  // Come il sito: nella coda si passa al prossimo, a coda finita si torna
  // alla Home con "Coda finita"; fuori dalla coda si resta qui.
  const goNext = () => {
    if (nextId) router.replace(`/transactions/${nextId}` as Href);
    else finishCategorizeQueue();
  };

  return (
    <>
      {header}
      <Screen refreshing={transaction.isRefetching} onRefresh={refresh}>
        {inQueue && queue.length > 0 ? (
          <Text variant="small" tone="muted">
            {t("queuePosition", { remaining: queue.length + 1 })}
          </Text>
        ) : null}

        <CategorizeForm
          transaction={row}
          nextId={nextId}
          inQueue={inQueue}
          onSaved={inQueue ? goNext : () => undefined}
          onSkip={goNext}
          // Il sito torna alla lista dei movimenti.
          onDeleted={() => router.dismissTo("/transactions" as Href)}
        />

        {/* Un'entrata vera (non un giroconto) si ripartisce da qui. Il viewer apre solo quella gia fatta. */}
        {row.amount > 0 && row.transferGroupId === null && !row.ignored && (canWrite || row.incomeEventId) ? (
          <Card>
            <View style={{ gap: 2 }}>
              <Text style={{ fontWeight: "600" }}>
                {row.incomeEventId ? tPayday("splitDone") : tPayday("splitThis")}
              </Text>
              <Text variant="small" tone="muted">
                {row.incomeEventId ? tPayday("splitDoneDesc") : tPayday("splitThisDesc")}
              </Text>
            </View>
            <Button
              title={row.incomeEventId ? tPayday("splitOpen") : tPayday("start")}
              variant={row.incomeEventId ? "secondary" : "primary"}
              onPress={() =>
                router.push(
                  (row.incomeEventId
                    ? `/payday/${row.incomeEventId}`
                    : `/payday/new?transaction=${row.id}`) as Href,
                )
              }
              style={{ marginTop: space.xs }}
            />
          </Card>
        ) : null}
      </Screen>
    </>
  );
}
