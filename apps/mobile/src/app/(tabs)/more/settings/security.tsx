/**
 * Sicurezza, come la scheda del sito: cambio password, passkey e verifica in
 * due passaggi. Password e secondo fattore passano da `/me/security`
 * (Better Auth dietro l'API); la passkey vuole l'origine del sito (WebAuthn)
 * e si registra nella pagina del sito, aperta nella sessione del browser.
 *
 * Cambio password, conferma e disattivazione del secondo fattore aprono una
 * sessione nuova: il token nuovo prende il posto del vecchio, cosi l'app
 * resta dentro. Il segreto si mostra come testo, senza una libreria di QR:
 * si copia o si apre direttamente nell'app di autenticazione.
 */
import { useState } from "react";
import { Alert, Linking, Platform, Text as RNText, View } from "react-native";
import { Stack } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "use-intl";
import { openWebSection } from "@/data/settings";
import { api, ApiError, saveToken } from "@/lib/api";
import { useSession } from "@/lib/session";
import { radius, space, usePalette } from "@/lib/theme";
import { Button, Card, Field, Notice, Screen, Text } from "@/components/ui";

type Status = { twoFactorEnabled: boolean };

/** La sessione e ruotata: si tiene il token nuovo e si rilegge tutto. */
function useRotate() {
  const client = useQueryClient();
  const session = useSession();
  return async (token: string | null | undefined) => {
    if (token) await saveToken(token);
    await client.invalidateQueries();
    await session.refreshMe().catch(() => undefined);
  };
}

function authError(error: unknown, fallback: string, tooMany: string): string {
  return error instanceof ApiError && error.code === "tooManyAttempts" ? tooMany : fallback;
}

export default function SecurityScreen() {
  const t = useTranslations("settings");
  const tAuth = useTranslations("auth");
  const tMobile = useTranslations("mobile.settings");
  const client = useQueryClient();
  const [opening, setOpening] = useState(false);
  const status = useQuery({
    queryKey: ["/me/security", null],
    queryFn: () => api.get<Status>("/me/security"),
  });

  async function openPasskeys() {
    setOpening(true);
    try {
      await openWebSection("/settings?section=account");
    } finally {
      setOpening(false);
      void client.invalidateQueries();
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: t("security"), headerLargeTitleEnabled: false }} />
      <Screen>
        <Text variant="small" tone="secondary">
          {t("securityDesc")}
        </Text>

        <PasswordForm />

        <Card>
          <Text variant="subheading">{tAuth("passkeys")}</Text>
          <Text variant="small" tone="secondary">
            {tAuth("passkeysDesc")}
          </Text>
          <Notice>{tMobile("passkeysWeb")}</Notice>
          <Button
            title={tMobile("openOnWeb")}
            variant="secondary"
            loading={opening}
            onPress={() => void openPasskeys()}
          />
        </Card>

        {status.data?.twoFactorEnabled ? <DisableTwoFactor /> : <EnableTwoFactor />}
      </Screen>
    </>
  );
}

function PasswordForm() {
  const t = useTranslations("settings");
  const tAuth = useTranslations("auth");
  const tCommon = useTranslations("common");
  const rotate = useRotate();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit() {
    setPending(true);
    setResult(null);
    try {
      const { token } = await api.post<{ token: string | null }>("/me/security/password", {
        currentPassword: current,
        newPassword: next,
      });
      await rotate(token);
      setCurrent("");
      setNext("");
      setResult({ ok: true, text: t("passwordChanged") });
    } catch (error) {
      setResult({
        ok: false,
        text: authError(error, tAuth("invalidCredentials"), tAuth("tooManyAttempts")),
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <Text variant="subheading">{t("changePassword")}</Text>
      <Field
        label={t("currentPassword")}
        value={current}
        onChangeText={setCurrent}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        autoCapitalize="none"
      />
      <Field
        label={t("newPassword")}
        hint={tAuth("passwordHint")}
        value={next}
        onChangeText={setNext}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        autoCapitalize="none"
      />
      {result ? <Text tone={result.ok ? "good" : "critical"}>{result.text}</Text> : null}
      <Button
        title={pending ? tCommon("saving") : tCommon("save")}
        loading={pending}
        disabled={current.length === 0 || next.length < 10}
        onPress={() => void submit()}
      />
    </Card>
  );
}

function EnableTwoFactor() {
  const tAuth = useTranslations("auth");
  const tCommon = useTranslations("common");
  const tSettings = useTranslations("settings");
  const tMobile = useTranslations("mobile.settings");
  const palette = usePalette();
  const rotate = useRotate();
  const [show, setShow] = useState(false);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const secret = setup
    ? new URL(setup.totpURI.replace("otpauth://", "https://")).searchParams.get("secret")
    : null;
  const mono = { color: palette.ink, fontFamily: Platform.OS === "ios" ? "Courier" : "monospace" };

  async function enable() {
    if (password.length < 1) return setError(tAuth("invalidCredentials"));
    setPending(true);
    setError(null);
    try {
      setSetup(
        await api.post<{ totpURI: string; backupCodes: string[] }>("/me/security/two-factor/enable", {
          password,
        }),
      );
      setPassword("");
      setCopied(false);
    } catch (failure) {
      setError(authError(failure, tAuth("invalidCredentials"), tAuth("tooManyAttempts")));
    } finally {
      setPending(false);
    }
  }

  async function verify() {
    if (!/^\d{6}$/.test(code.trim())) return setVerifyError(tAuth("twoFactorInvalid"));
    setVerifying(true);
    setVerifyError(null);
    try {
      const { token } = await api.post<{ token: string | null }>("/me/security/two-factor/verify", {
        code: code.trim(),
      });
      await rotate(token);
      Alert.alert(tAuth("twoFactorTitle"), tAuth("twoFactorOn"));
    } catch (failure) {
      setVerifyError(authError(failure, tAuth("twoFactorInvalid"), tAuth("tooManyAttempts")));
    } finally {
      setVerifying(false);
    }
  }

  return (
    <Card>
      <Text variant="subheading">{tAuth("twoFactorEnable")}</Text>
      <Text variant="small" tone="secondary">
        {tAuth("twoFactorScan")}
      </Text>

      {!show ? (
        <Button title={tAuth("twoFactorEnable")} variant="secondary" onPress={() => setShow(true)} />
      ) : !setup ? (
        <>
          <Field
            label={tAuth("password")}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            autoCapitalize="none"
          />
          {error ? <Text tone="critical">{error}</Text> : null}
          <Button
            title={pending ? tCommon("saving") : tCommon("confirm")}
            loading={pending}
            onPress={() => void enable()}
          />
        </>
      ) : null}

      {setup ? (
        <View
          style={{
            backgroundColor: palette.surface2,
            borderRadius: radius.card,
            padding: space.lg,
            gap: space.sm,
          }}
        >
          <Text variant="small" style={{ fontWeight: "700" }}>
            {tAuth("twoFactorSecret")}
          </Text>
          <RNText selectable style={[mono, { fontSize: 15 }]}>
            {secret}
          </RNText>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            <Button
              title={copied ? tSettings("inviteCopied") : tMobile("copy")}
              variant="secondary"
              size="sm"
              onPress={() =>
                void Clipboard.setStringAsync(secret ?? "")
                  .then(() => setCopied(true))
                  .catch(() => undefined)
              }
            />
            <Button
              title={tAuth("twoFactorOpenApp")}
              variant="ghost"
              size="sm"
              onPress={() => void Linking.openURL(setup.totpURI).catch(() => undefined)}
            />
          </View>

          {setup.backupCodes.length > 0 ? (
            <>
              <Text variant="small" style={{ fontWeight: "700", marginTop: space.sm }}>
                {tAuth("twoFactorBackupCodes")}
              </Text>
              <RNText selectable style={[mono, { fontSize: 14, lineHeight: 22 }]}>
                {setup.backupCodes.join("\n")}
              </RNText>
            </>
          ) : null}

          <Text variant="small" tone="secondary" style={{ marginTop: space.sm }}>
            {tAuth("twoFactorConfirmHint")}
          </Text>
          <Field
            label={tAuth("twoFactorCode")}
            hint={tAuth("twoFactorHint")}
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            maxLength={6}
          />
          {verifyError ? <Text tone="critical">{verifyError}</Text> : null}
          <Button
            title={verifying ? tCommon("saving") : tCommon("confirm")}
            loading={verifying}
            onPress={() => void verify()}
          />
        </View>
      ) : null}
    </Card>
  );
}

function DisableTwoFactor() {
  const tAuth = useTranslations("auth");
  const tCommon = useTranslations("common");
  const rotate = useRotate();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function disable() {
    if (password.length < 1) return setError(tAuth("invalidCredentials"));
    setPending(true);
    setError(null);
    try {
      const { token } = await api.post<{ token: string | null }>("/me/security/two-factor/disable", {
        password,
      });
      await rotate(token);
      Alert.alert(tAuth("twoFactorTitle"), tAuth("twoFactorOff"));
    } catch (failure) {
      setError(authError(failure, tAuth("invalidCredentials"), tAuth("tooManyAttempts")));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <Text variant="subheading">{tAuth("twoFactorTitle")}</Text>
      <Text variant="small" tone="good">
        {tAuth("twoFactorActive")}
      </Text>
      <Field
        label={tAuth("password")}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        autoCapitalize="none"
      />
      {error ? <Text tone="critical">{error}</Text> : null}
      <Button
        title={pending ? tCommon("saving") : tAuth("twoFactorDisable")}
        variant="secondary"
        loading={pending}
        onPress={() => void disable()}
      />
    </Card>
  );
}
