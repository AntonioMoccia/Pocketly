/**
 * Impostazioni, nelle stesse quattro sezioni del sito (Budget, Dati, Account,
 * Avanzate). Ogni scheda del sito e una schermata a parte; lingua e tema, che
 * sul sito stanno nel menu dell'utente, qui stanno nella sezione Account.
 */
import { useState } from "react";
import { Alert, View } from "react-native";
import { router, Stack, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { api } from "@/lib/api";
import { useMe, useSession } from "@/lib/session";
import {
  currentThemePreference,
  saveThemePreference,
  space,
  THEMES,
  type ThemePreference,
} from "@/lib/theme";
import { Card, Chip, Divider, ListRow, Screen, Section, Text, useErrorMessage } from "@/components/ui";

const LOCALES = [
  { code: "it", label: "Italiano" },
  { code: "en", label: "English" },
] as const;

export default function SettingsScreen() {
  const t = useTranslations("settings");
  const tThemes = useTranslations("settings.themes");
  const tNotion = useTranslations("notion");
  const me = useMe();
  const session = useSession();
  const message = useErrorMessage();
  const [savingLocale, setSavingLocale] = useState(false);
  const [theme, setTheme] = useState<ThemePreference>(currentThemePreference);

  const go = (path: string) => () => router.push(path as Href);

  async function setLocale(code: "it" | "en") {
    if (code === me.locale || savingLocale) return;
    setSavingLocale(true);
    try {
      // Il profilo cambia sul server; rileggendo `/me` l'app passa subito alla nuova lingua.
      await api.put("/me/locale", { locale: code });
      await session.refreshMe();
    } catch (error) {
      Alert.alert(t("language"), message(error));
    } finally {
      setSavingLocale(false);
    }
  }

  async function chooseTheme(next: ThemePreference) {
    setTheme(next);
    try {
      await saveThemePreference(next);
    } catch (error) {
      Alert.alert(t("theme"), message(error));
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: t("title") }} />
      <Screen>
        <Section title={t("sections.budget")}>
          <Card style={{ gap: 0 }}>
            <ListRow
              title={t("templatesLink")}
              subtitle={t("templatesLinkDesc")}
              onPress={go("/more/templates")}
            />
            <Divider />
            <ListRow
              title={t("categories")}
              subtitle={t("categoriesDesc")}
              onPress={go("/more/settings/categories")}
            />
            <Divider />
            <ListRow title={t("rules")} subtitle={t("rulesDesc")} onPress={go("/more/settings/rules")} />
          </Card>
        </Section>

        <Section title={t("sections.data")}>
          <Card style={{ gap: 0 }}>
            <ListRow title={t("data")} subtitle={t("dataDesc")} onPress={go("/more/settings/data")} />
            {/* Come sul sito: il viewer esporta ma non importa. */}
            {me.canWrite ? (
              <>
                <Divider />
                <ListRow
                  title={t("importNotion")}
                  subtitle={tNotion("subtitle")}
                  onPress={go("/more/settings/notion")}
                />
              </>
            ) : null}
          </Card>
        </Section>

        <Section title={t("sections.account")}>
          <Card style={{ gap: 0 }}>
            <ListRow
              title={t("household")}
              subtitle={t("householdDesc")}
              onPress={go("/more/settings/household")}
            />
            <Divider />
            <ListRow
              title={t("members")}
              subtitle={t("membersDesc")}
              onPress={go("/more/settings/members")}
            />
            <Divider />
            <ListRow
              title={t("security")}
              subtitle={t("securityDesc")}
              onPress={go("/more/settings/security")}
            />
            <Divider />
            <ListRow
              title={t("sessions")}
              subtitle={t("sessionsDesc")}
              onPress={go("/more/settings/devices")}
            />
            <Divider />
            <View style={{ gap: space.sm, paddingVertical: space.md }}>
              <Text variant="body" style={{ fontWeight: "600" }}>
                {t("language")}
              </Text>
              <View style={{ flexDirection: "row", gap: space.sm }}>
                {LOCALES.map((option) => (
                  <Chip
                    key={option.code}
                    label={option.label}
                    selected={me.locale === option.code}
                    onPress={() => void setLocale(option.code)}
                  />
                ))}
              </View>
            </View>
            <Divider />
            {/* Gli stessi tre temi del menu utente del sito; la scelta vale su questo telefono. */}
            <View style={{ gap: space.sm, paddingVertical: space.md }}>
              <Text variant="body" style={{ fontWeight: "600" }}>
                {t("theme")}
              </Text>
              <View style={{ flexDirection: "row", gap: space.sm }}>
                {THEMES.map((option) => (
                  <Chip
                    key={option}
                    label={tThemes(option)}
                    selected={theme === option}
                    onPress={() => void chooseTheme(option)}
                  />
                ))}
              </View>
            </View>
          </Card>
        </Section>

        <Section title={t("sections.advanced")}>
          <Card style={{ gap: 0 }}>
            <ListRow
              title={t("instance")}
              subtitle={t("instanceDesc")}
              onPress={go("/more/settings/instance")}
            />
          </Card>
        </Section>
      </Screen>
    </>
  );
}
