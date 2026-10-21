/**
 * Giroconti da fare, da soli: sul sito sono una scheda della lista
 * movimenti, qui una schermata a cui porta il "Da fare" della Home.
 */
import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { useRefreshAll, useTransferTodos } from "@/data/queries";
import { useMe } from "@/lib/session";
import { Empty, ErrorView, Loading, Screen } from "@/components/ui";
import { TransferTodos } from "@/components/transfer-todos";

export default function TransfersScreen() {
  const t = useTranslations("transactions");
  const tTodo = useTranslations("todo");
  const me = useMe();
  const todos = useTransferTodos();
  const refresh = useRefreshAll();
  const count = todos.data?.length ?? 0;

  const title = t("filters.transfer");

  const header = <Stack.Screen options={{ title, headerLargeTitleEnabled: false }} />;
  if (todos.error && !todos.data) {
    return (
      <>
        {header}
        <ErrorView error={todos.error} onRetry={refresh} />
      </>
    );
  }
  if (!todos.data) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }

  return (
    <>
      {header}
      <Screen refreshing={todos.isRefetching} onRefresh={refresh}>
        {count === 0 ? (
          <Empty title={tTodo("allDone")} description={tTodo("allDoneDesc")} />
        ) : (
          <TransferTodos todos={todos.data} locale={me.locale} canWrite={me.canWrite} />
        )}
      </Screen>
    </>
  );
}
