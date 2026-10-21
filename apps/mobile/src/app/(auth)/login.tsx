/**
 * Primo passo, come in Nextcloud: l'indirizzo del server Pocketly. Poi si
 * apre la pagina di accesso del server nel browser, dove si entra (anche con
 * passkey o secondo fattore) e si concede l'accesso all'app.
 */
import { useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { useTranslations } from "use-intl";
import { useSession } from "@/lib/session";
import { ApiError } from "@/lib/api";
import { Button, Card, Field, Notice, Screen, Text, useErrorMessage } from "@/components/ui";
import { space } from "@/lib/theme";

export default function LoginScreen() {
  const t = useTranslations("mobile.login");
  const session = useSession();
  const message = useErrorMessage();
  const [server, setServer] = useState(session.server ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!server.trim()) {
      setError(t("missing"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const outcome = await session.connect(server);
      if (outcome === "denied") setError(t("denied"));
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === "notPocketly"
          ? t("notPocketly")
          : failure instanceof ApiError && failure.code === "appCodeInvalid"
            ? t("expired")
            : message(failure),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Screen contentStyle={{ paddingTop: 96, gap: space.xl }}>
        <View style={{ gap: space.sm }}>
          <Text variant="eyebrow" tone="accent">
            Pocketly
          </Text>
          <Text variant="title">{t("title")}</Text>
          <Text tone="secondary">{t("subtitle")}</Text>
        </View>

        <Card style={{ gap: space.lg }}>
          <Field
            label={t("server")}
            hint={t("serverHint")}
            value={server}
            onChangeText={setServer}
            placeholder="192.168.1.10:3000"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            textContentType="URL"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          {error ? <Notice tone="critical">{error}</Notice> : null}
          <Button title={t("continue")} onPress={submit} loading={busy} />
        </Card>

        <Text variant="small" tone="muted" style={{ textAlign: "center" }}>
          {t("howItWorks")}
        </Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}
