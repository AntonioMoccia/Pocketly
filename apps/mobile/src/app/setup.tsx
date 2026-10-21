/**
 * Utente senza household: la configurazione iniziale (household, conti,
 * modello) si fa dal sito, con lo schermo grande. Qui si spiega e si apre.
 */
import { View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useTranslations } from "use-intl";
import { useSession } from "@/lib/session";
import { webUrl } from "@/lib/web";
import { Button, Card, Screen, Text } from "@/components/ui";
import { space } from "@/lib/theme";

export default function SetupScreen() {
  const t = useTranslations("mobile.setup");
  const { refreshMe, signOut } = useSession();
  return (
    <Screen contentStyle={{ paddingTop: 96, gap: space.xl }}>
      <View style={{ gap: space.sm }}>
        <Text variant="title">{t("title")}</Text>
        <Text tone="secondary">{t("description")}</Text>
      </View>
      <Card style={{ gap: space.md }}>
        <Button
          title={t("openWeb")}
          onPress={() => void WebBrowser.openBrowserAsync(webUrl("/onboarding"))}
        />
        <Button title={t("check")} variant="secondary" onPress={() => void refreshMe()} />
      </Card>
      <Button title={t("signOut")} variant="ghost" onPress={() => void signOut()} />
    </Screen>
  );
}
