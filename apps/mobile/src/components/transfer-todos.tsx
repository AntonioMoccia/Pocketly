/**
 * Giroconti da fare: una riga per bonifico, con la spunta per segnarlo
 * fatto. Come la scheda gialla della lista movimenti del sito.
 */
import { Alert, View } from "react-native";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import { useAction, type TransferTodo } from "@/data/queries";
import { api } from "@/lib/api";
import { space } from "@/lib/theme";
import { Button, Card, Divider, Text, useErrorMessage } from "./ui";

export function TransferTodos({
  todos,
  locale,
  canWrite,
}: {
  todos: TransferTodo[];
  locale: string;
  canWrite: boolean;
}) {
  const t = useTranslations("transactions");
  const message = useErrorMessage();
  const settle = useAction((todoId: string) =>
    api.post(`/transfer-todos/${encodeURIComponent(todoId)}/done`, { done: true }),
  );

  return (
    <Card tone="warning" style={{ gap: 0 }}>
      <Text variant="subheading" style={{ marginBottom: space.sm }}>
        {t("transfersTodo", { count: todos.length })}
      </Text>
      {todos.map((todo, index) => (
        <View key={todo.id}>
          {index > 0 ? <Divider /> : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="small" tone="secondary" numberOfLines={2}>
                {todo.fromAccountName} → {todo.toAccountName}
              </Text>
              <Text numeric style={{ fontWeight: "700" }}>
                {formatMoney(todo.amount, todo.currency.trim(), locale, { compact: true })}
              </Text>
            </View>
            {canWrite ? (
              <Button
                title={`✓ ${t("markTransferDone")}`}
                size="sm"
                variant="secondary"
                loading={settle.isPending && settle.variables === todo.id}
                onPress={() =>
                  settle.mutate(todo.id, { onError: (error) => Alert.alert(message(error)) })
                }
              />
            ) : null}
          </View>
        </View>
      ))}
      <Text variant="caption" tone="secondary" style={{ marginTop: space.sm }}>
        {t("transfersAutoNote")}
      </Text>
    </Card>
  );
}
