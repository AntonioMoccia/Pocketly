/**
 * "Altro": account, server collegato e uscita. Uscire chiude la sessione del
 * token sul server e lo cancella dal telefono; si torna alla scelta del server.
 */
import { Alert } from "react-native";
import { router, Stack, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { useMe, useSession } from "@/lib/session";
import { Button, Card, Divider, ListRow, Screen, Text } from "@/components/ui";

export default function MoreScreen() {
  const tNav = useTranslations("nav");
  const tMobile = useTranslations("mobile");
  const tCommon = useTranslations("common");
  const tTemplates = useTranslations("templates");
  const session = useSession();
  const me = useMe();

  function confirmSignOut() {
    Alert.alert(tNav("signOut"), tMobile("more.signOutQuestion"), [
      { text: tCommon("cancel"), style: "cancel" },
      { text: tNav("signOut"), style: "destructive", onPress: () => void session.signOut() },
    ]);
  }

  return (
    <>
      <Stack.Screen options={{ title: tMobile("tabs.more") }} />
      <Screen>
        <Card style={{ gap: 0 }}>
          {/* La barra ha gia cinque schede: il budget sta in cima ad "Altro". */}
          <ListRow title={tNav("budget")} onPress={() => router.push("/more/budget" as Href)} />
          <Divider />
          <ListRow title={tNav("goals")} onPress={() => router.push("/more/goals" as Href)} />
          <Divider />
          <ListRow title={tTemplates("title")} onPress={() => router.push("/more/templates" as Href)} />
          <Divider />
          <ListRow title={tNav("settings")} onPress={() => router.push("/more/settings" as Href)} />
        </Card>
        <Card style={{ gap: 0 }}>
          <Text variant="heading">{tMobile("more.account")}</Text>
          <ListRow title={me.user.name || me.user.email} subtitle={me.user.email} />
          <Divider />
          <ListRow title={me.household.name} />
        </Card>
        <Card style={{ gap: 0 }}>
          <Text variant="heading">{tMobile("more.server")}</Text>
          <ListRow title={session.server ?? "—"} />
        </Card>
        <Button title={tNav("signOut")} variant="secondary" onPress={confirmSignOut} />
      </Screen>
    </>
  );
}
