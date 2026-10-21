/**
 * Modelli di ripartizione, come la pagina del sito: l'elenco con tipo di
 * entrata e predefinito, e da qui si crea un modello nuovo.
 */
import { View } from "react-native";
import { router, Stack, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { useRefreshAll, useTemplates } from "@/data/queries";
import { useMe } from "@/lib/session";
import { space } from "@/lib/theme";
import { Badge, Button, Card, Divider, Empty, ErrorView, ListRow, Loading, Screen, Text } from "@/components/ui";

export default function TemplatesScreen() {
  const t = useTranslations("templates");
  const tPayday = useTranslations("payday");
  const me = useMe();
  const templates = useTemplates();
  const refresh = useRefreshAll();

  const header = <Stack.Screen options={{ title: t("title"), headerLargeTitleEnabled: false }} />;

  if (templates.error && !templates.data) {
    return (
      <>
        {header}
        <ErrorView error={templates.error} onRetry={refresh} />
      </>
    );
  }
  if (!templates.data) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }

  return (
    <>
      {header}
      <Screen refreshing={templates.isRefetching} onRefresh={refresh}>
        <Text variant="small" tone="secondary">
          {t("subtitle")}
        </Text>

        {me.canWrite ? (
          <Button title={`+ ${t("new")}`} onPress={() => router.push("/more/templates/new" as Href)} />
        ) : null}

        <Card style={{ paddingVertical: space.xs, gap: 0 }}>
          {templates.data.length === 0 ? (
            <Empty title={t("empty")} description={t("emptyDesc")} />
          ) : (
            templates.data.map((template, index) => (
              <View key={template.id}>
                {index > 0 ? <Divider /> : null}
                <ListRow
                  title={template.name}
                  subtitle={t("lineCount", { count: template.lineCount })}
                  right={
                    <View style={{ alignItems: "flex-end", gap: 4 }}>
                      {template.isDefault ? <Badge label={t("isDefault")} tone="good" /> : null}
                      {template.incomeKind ? <Badge label={tPayday(`kinds.${template.incomeKind}`)} /> : null}
                    </View>
                  }
                  onPress={() =>
                    router.push(`/more/templates/${encodeURIComponent(template.id)}` as Href)
                  }
                />
              </View>
            ))
          )}
        </Card>
      </Screen>
    </>
  );
}
