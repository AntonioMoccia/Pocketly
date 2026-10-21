/**
 * Coda guidata: le uscite da categorizzare una alla volta, come
 * `/transactions/next` del sito. Salvando o saltando si passa alla
 * successiva senza cambiare schermata; a coda finita (o gia vuota) si torna
 * alla Home con "Coda finita", dove porta il sito.
 */
import { useEffect, useState } from "react";
import { router, Stack, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { useRefreshAll, useTransactions } from "@/data/queries";
import { ErrorView, Loading, Screen, Text } from "@/components/ui";
import { CategorizeForm } from "@/components/categorize-form";
import { finishCategorizeQueue } from "@/data/flows";

export default function ReviewScreen() {
  const t = useTranslations("transactions");
  const refresh = useRefreshAll();
  const pending = useTransactions({ uncategorized: true, limit: 200 });
  // Salvati e saltati escono subito dalla coda, senza aspettare la rilettura.
  const [handled, setHandled] = useState<string[]>([]);

  const queue = (pending.data ?? []).filter(
    (row) => row.amount < 0 && !row.transferGroupId && !row.ignored && !handled.includes(row.id),
  );
  const current = queue[0];
  const finished = Boolean(pending.data) && !current;
  useEffect(() => {
    if (finished) finishCategorizeQueue();
  }, [finished]);

  const header = (
    <Stack.Screen options={{ title: t("filters.uncategorized"), headerLargeTitleEnabled: false }} />
  );

  if (pending.error && !pending.data) {
    return (
      <>
        {header}
        <ErrorView error={pending.error} onRetry={refresh} />
      </>
    );
  }
  if (!pending.data) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }

  const advance = () => {
    if (current) setHandled((previous) => [...previous, current.id]);
  };

  return (
    <>
      {header}
      <Screen refreshing={pending.isRefetching} onRefresh={refresh}>
        {current ? (
          <>
            {/* Come il sito: la posizione si mostra se dopo questo ce n'e un altro. */}
            {queue.length > 1 ? (
              <Text variant="small" tone="muted">
                {t("queuePosition", { remaining: queue.length })}
              </Text>
            ) : null}
            <CategorizeForm
              transaction={current}
              nextId={queue[1]?.id ?? null}
              inQueue
              onSaved={advance}
              onSkip={advance}
              // Il sito, dopo un'eliminazione, torna alla lista dei movimenti.
              onDeleted={() => router.dismissTo("/transactions" as Href)}
            />
          </>
        ) : (
          <Loading />
        )}
      </Screen>
    </>
  );
}

