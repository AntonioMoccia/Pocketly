/**
 * Regole di categorizzazione, come la scheda del sito: nascono dalle
 * correzioni sui movimenti; qui si leggono e si eliminano.
 */
import { Alert, View } from "react-native";
import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import {
  useAction,
  useCategories,
  useEnvelopes,
  useRefreshAll,
  useRules,
} from "@/data/queries";
import { api } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import {
  Button,
  Card,
  Divider,
  ErrorView,
  Loading,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

export default function RulesScreen() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const me = useMe();
  const refresh = useRefreshAll();
  const message = useErrorMessage();
  const rules = useRules();
  const categories = useCategories();
  const envelopes = useEnvelopes();

  const remove = useAction((ruleId: string) => api.delete(`/rules/${encodeURIComponent(ruleId)}`));

  /** Chiede conferma prima di un'azione che non si annulla, come il sito. */
  function askConfirm(title: string, question: string, label: string, run: () => void) {
    Alert.alert(title, question, [
      { text: tCommon("cancel"), style: "cancel" },
      { text: label, style: "destructive", onPress: run },
    ]);
  }

  if (rules.error && !rules.data) return <ErrorView error={rules.error} onRetry={refresh} />;
  if (!rules.data || !categories.data || !envelopes.data) return <Loading />;

  const categoryById = new Map(categories.data.map((category) => [category.id, category.name]));
  const envelopeById = new Map(envelopes.data.map((envelope) => [envelope.id, envelope.name]));

  return (
    <>
      <Stack.Screen options={{ title: t("rules"), headerLargeTitleEnabled: false }} />
      <Screen refreshing={rules.isRefetching} onRefresh={refresh}>
        <Text variant="small" tone="secondary">
          {t("rulesDesc")}
        </Text>
        <Card style={{ gap: 0 }}>
          {rules.data.length === 0 ? (
            <Text variant="small" tone="muted">
              {t("rulesEmpty")}
            </Text>
          ) : (
            rules.data.map((rule, index) => (
              <View key={rule.id}>
                {index > 0 ? <Divider /> : null}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: space.sm,
                    paddingVertical: space.md,
                  }}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="small" numberOfLines={2}>
                      {t(`ruleFields.${rule.field}`)} {t(`ruleOperators.${rule.operator}`)}{" "}
                      <Text variant="small" style={{ fontWeight: "700" }}>
                        {rule.value}
                      </Text>
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      → {rule.categoryId ? categoryById.get(rule.categoryId) : "—"}
                      {rule.envelopeId ? ` · ${envelopeById.get(rule.envelopeId) ?? ""}` : ""}
                    </Text>
                  </View>
                  {me.canWrite ? (
                    <Button
                      title={t("deleteRule")}
                      variant="ghost"
                      size="sm"
                      disabled={remove.isPending}
                      onPress={() =>
                        askConfirm(rule.value, t("deleteRuleQuestion"), t("deleteRule"), () =>
                          void remove
                            .mutateAsync(rule.id)
                            .catch((error: unknown) => Alert.alert(t("rules"), message(error))),
                        )
                      }
                    />
                  ) : null}
                </View>
              </View>
            ))
          )}
        </Card>
      </Screen>
    </>
  );
}
