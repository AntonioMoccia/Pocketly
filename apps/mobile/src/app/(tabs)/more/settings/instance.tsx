/**
 * Istanza, come la scheda del sito: edizione, registrazioni, data degli
 * ultimi tassi di cambio; aggiornamento dei tassi e snapshot a mano.
 */
import { Alert, View } from "react-native";
import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { formatDate } from "@pocketly/domain/date";
import { useAction, useRefreshAll } from "@/data/queries";
import { useInstance, useLatestRates } from "@/data/settings";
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

export default function InstanceScreen() {
  const t = useTranslations("settings");
  const me = useMe();
  const refresh = useRefreshAll();
  const message = useErrorMessage();
  const instance = useInstance();
  const rates = useLatestRates();

  const refreshRates = useAction(() => api.post("/fx/refresh", {}));
  const snapshot = useAction(() => api.post("/networth/snapshot", {}));

  if (instance.error && !instance.data) return <ErrorView error={instance.error} onRetry={refresh} />;
  if (!instance.data || !rates.data) return <Loading />;

  const rows = [
    { label: t("edition"), value: t(`editions.${instance.data.edition}`) },
    { label: t("signupMode"), value: t(`signupModes.${instance.data.signup}`) },
    {
      label: t("fxRates"),
      value: rates.data.date ? formatDate(rates.data.date, me.locale) : t("jobsNever"),
    },
  ];

  const fail = (error: unknown) => Alert.alert(t("instance"), message(error));

  return (
    <>
      <Stack.Screen options={{ title: t("instance"), headerLargeTitleEnabled: false }} />
      <Screen refreshing={instance.isRefetching || rates.isRefetching} onRefresh={refresh}>
        <Text variant="small" tone="secondary">
          {t("instanceDesc")}
        </Text>
        <Card style={{ gap: 0 }}>
          {rows.map((row, index) => (
            <View key={row.label}>
              {index > 0 ? <Divider /> : null}
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  gap: space.md,
                  paddingVertical: space.md,
                }}
              >
                <Text tone="secondary">{row.label}</Text>
                <Text style={{ fontWeight: "700" }}>{row.value}</Text>
              </View>
            </View>
          ))}
        </Card>
        {me.canWrite ? (
          <View style={{ gap: space.sm }}>
            <Button
              title={t("refreshRates")}
              variant="secondary"
              loading={refreshRates.isPending}
              onPress={() => void refreshRates.mutateAsync(undefined).catch(fail)}
            />
            <Button
              title={t("snapshotNow")}
              variant="secondary"
              loading={snapshot.isPending}
              onPress={() => void snapshot.mutateAsync(undefined).catch(fail)}
            />
          </View>
        ) : null}
      </Screen>
    </>
  );
}
