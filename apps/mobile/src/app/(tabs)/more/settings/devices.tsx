/**
 * Dispositivi collegati, come la scheda del sito: le sessioni aperte con
 * l'account (browser, app, script). Quella di questo telefono non si
 * disconnette da qui: per quella c'e "Esci".
 */
import { Alert, View } from "react-native";
import { Stack } from "expo-router";
import { useTranslations } from "use-intl";
import { formatDate } from "@pocketly/domain/date";
import { useAction, useRefreshAll, useSessions } from "@/data/queries";
import { describeClient } from "@/data/settings";
import { api } from "@/lib/api";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import {
  Badge,
  Button,
  Card,
  Divider,
  ErrorView,
  Loading,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

export default function DevicesScreen() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const me = useMe();
  const refresh = useRefreshAll();
  const message = useErrorMessage();
  const sessions = useSessions();

  const revoke = useAction((sessionId: string) =>
    api.delete(`/me/sessions/${encodeURIComponent(sessionId)}`),
  );

  /** Chiede conferma prima di un'azione che non si annulla, come il sito. */
  function askConfirm(title: string, question: string, label: string, run: () => void) {
    Alert.alert(title, question, [
      { text: tCommon("cancel"), style: "cancel" },
      { text: label, style: "destructive", onPress: run },
    ]);
  }

  if (sessions.error && !sessions.data) return <ErrorView error={sessions.error} onRetry={refresh} />;
  if (!sessions.data) return <Loading />;

  return (
    <>
      <Stack.Screen options={{ title: t("sessions"), headerLargeTitleEnabled: false }} />
      <Screen refreshing={sessions.isRefetching} onRefresh={refresh}>
        <Text variant="small" tone="secondary">
          {t("sessionsDesc")}
        </Text>
        <Card style={{ gap: 0 }}>
          {sessions.data.map((session, index) => (
            <View key={session.id}>
              {index > 0 ? <Divider /> : null}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: space.sm,
                  paddingVertical: space.md,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text variant="small" numberOfLines={1} style={{ fontWeight: "600" }}>
                    {describeClient(session.userAgent)}
                  </Text>
                  {session.current ? <Badge label={t("sessionCurrent")} tone="good" /> : null}
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {t("sessionDetail", {
                      ip: session.ipAddress ?? "—",
                      date: formatDate(session.updatedAt.slice(0, 10), me.locale),
                    })}
                  </Text>
                </View>
                {session.current ? null : (
                  <Button
                    title={t("sessionRevoke")}
                    variant="ghost"
                    size="sm"
                    disabled={revoke.isPending}
                    onPress={() =>
                      askConfirm(describeClient(session.userAgent), t("sessionRevokeQuestion"), t("sessionRevoke"), () =>
                        void revoke
                          .mutateAsync(session.id)
                          .catch((error: unknown) => Alert.alert(t("sessions"), message(error))),
                      )
                    }
                  />
                )}
              </View>
            </View>
          ))}
        </Card>
        <Text variant="caption" tone="muted">
          {t("sessionsHelp")}
        </Text>
      </Screen>
    </>
  );
}
