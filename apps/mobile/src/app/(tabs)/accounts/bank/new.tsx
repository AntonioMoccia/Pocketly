/**
 * "Collega banca": si sceglie la banca dal catalogo, si autorizza sul suo
 * sito e si torna qui. Partito da un conto, si torna al conto ad abbinarlo;
 * altrimenti alla banca appena collegata.
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { router, Stack, useLocalSearchParams, type Href } from "expo-router";
import { Image } from "expo-image";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "use-intl";
import { useBankInstitutions, useBankStatus } from "@/data/queries";
import { ApiError } from "@/lib/api";
import { connectBank } from "@/lib/bank-connect";
import { useMe } from "@/lib/session";
import { radius, space, usePalette } from "@/lib/theme";
import {
  Badge,
  Card,
  Divider,
  Field,
  ListRow,
  Loading,
  Notice,
  Screen,
  Text,
  useErrorMessage,
} from "@/components/ui";

/** Errori che possono arrivare dal ritorno della banca, come sul sito. */
const KNOWN_ERRORS = ["denied", "bankStateInvalid", "bankNoAccounts", "bank_consent_expired", "bank_upstream"];

export default function NewBankScreen() {
  const params = useLocalSearchParams<{ account?: string; country?: string; replaces?: string }>();
  const { account, replaces } = params;
  const country = /^[A-Z]{2}$/.test(params.country ?? "") ? params.country! : "IT";
  const palette = usePalette();
  const t = useTranslations("bank");
  const me = useMe();
  const message = useErrorMessage();
  const client = useQueryClient();
  const status = useBankStatus();
  const institutions = useBankInstitutions(status.data?.enabled && me.isOwner ? country : null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function pick(aspspName: string) {
    setBusy(aspspName);
    try {
      const outcome = await connectBank({
        aspspName,
        country,
        language: me.locale,
        replacesConnectionId: replaces || undefined,
      });
      if (outcome.status === "ok") {
        await client.invalidateQueries();
        // Partito da un conto si torna li a scegliere; altrimenti si abbinano i conti trovati.
        router.replace(
          (account
            ? `/accounts/${account}?bank=${outcome.connectionId}`
            : `/accounts/bank/${outcome.connectionId}?linked=1`) as Href,
        );
      } else if (outcome.status === "denied") {
        Alert.alert(t("connectTitle"), t("callbackErrors.denied"));
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      Alert.alert(
        t("connectTitle"),
        code && KNOWN_ERRORS.includes(code)
          ? t(`callbackErrors.${code}`)
          : error instanceof ApiError && error.status === 0
            ? message(error)
            : t("callbackErrors.generic"),
      );
    } finally {
      setBusy(null);
    }
  }

  const header = <Stack.Screen options={{ title: t("connectTitle"), headerLargeTitleEnabled: false }} />;

  const privacy = (
    <Text variant="caption" tone="muted">
      {t("privacyNote")}
    </Text>
  );

  if (status.data && !status.data.enabled) {
    return (
      <>
        {header}
        <Screen>
          <Card>
            <Text variant="subheading">{t("notConfiguredTitle")}</Text>
            <Text variant="small" tone="secondary">
              {t("notConfiguredDesc")}
            </Text>
            <View style={{ backgroundColor: palette.surface2, borderRadius: radius.field, padding: space.md }}>
              <Text variant="caption" style={{ fontFamily: "Menlo" }}>
                {"ENABLE_BANKING_APP_ID=...\nENABLE_BANKING_PRIVATE_KEY=/percorso/chiave.pem"}
              </Text>
            </View>
          </Card>
          {privacy}
        </Screen>
      </>
    );
  }
  if (status.data && !me.isOwner) {
    return (
      <>
        {header}
        <Screen>
          <Notice tone="warning">{t("ownerOnly")}</Notice>
          {privacy}
        </Screen>
      </>
    );
  }
  // Se Enable Banking rifiuta o non risponde, la pagina lo dice invece di andare in errore.
  const providerError = institutions.error
    ? institutions.error instanceof ApiError && institutions.error.code === "bank_unauthorized"
      ? t("providerUnauthorized")
      : t("providerDown")
    : null;
  if (status.error || providerError) {
    return (
      <>
        {header}
        <Screen refreshing={false} onRefresh={() => void client.invalidateQueries()}>
          <Notice tone="critical">{providerError ?? message(status.error)}</Notice>
          {privacy}
        </Screen>
      </>
    );
  }
  if (!institutions.data) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }

  const needle = query.trim().toLocaleLowerCase();
  const banks = institutions.data.filter((bank) => bank.name.toLocaleLowerCase().includes(needle));

  return (
    <>
      {header}
      <Screen>
        <Text variant="small" tone="secondary">
          {t("connectSubtitle")}
        </Text>
        <Field
          placeholder={t("searchBank")}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
        />
        {busy ? <Notice>{t("redirecting")}</Notice> : null}
        <Card style={{ gap: 0 }}>
          {banks.length === 0 ? (
            <Text variant="small" tone="muted">
              {t("noBanks")}
            </Text>
          ) : (
            banks.map((bank, index) => (
              <View key={`${bank.country}-${bank.name}`}>
                {index > 0 ? <Divider /> : null}
                <ListRow
                  title={bank.name}
                  right={bank.beta ? <Badge label="beta" tone="warning" /> : undefined}
                  left={
                    // Loghi solo da indirizzi https, come sul sito.
                    bank.logo?.startsWith("https://") ? (
                      <Image
                        source={bank.logo}
                        contentFit="contain"
                        style={{ width: 32, height: 32, borderRadius: radius.field / 2 }}
                      />
                    ) : undefined
                  }
                  chevron
                  onPress={busy ? undefined : () => void pick(bank.name)}
                />
              </View>
            ))
          )}
        </Card>
        {privacy}
      </Screen>
    </>
  );
}
