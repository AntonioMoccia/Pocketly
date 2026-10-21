/**
 * "Da fare": le prossime azioni, una riga e un bottone ciascuna, come sul
 * sito. Ogni voce porta alla schermata dell'app che la risolve.
 */
import { View } from "react-native";
import { router, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import type { TodoItem } from "@/data/queries";
import { space, usePalette } from "@/lib/theme";
import { Button, Card, Divider, Text } from "./ui";

export function TodoCard({
  items,
  locale,
  currency,
}: {
  items: TodoItem[];
  locale: string;
  currency: string;
}) {
  const t = useTranslations("todo");
  const palette = usePalette();

  if (items.length === 0) {
    return (
      <Card tone="good" style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: palette.good,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text tone="onAccent" style={{ fontWeight: "800" }}>
            ✓
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="subheading">{t("allDone")}</Text>
          <Text variant="small" tone="secondary">
            {t("allDoneDesc")}
          </Text>
        </View>
      </Card>
    );
  }

  const money = (cents: number, code = currency) =>
    formatMoney(cents, code, locale, { compact: true });

  const row = (
    item: TodoItem,
  ): { title: string; detail?: string; href: Href; action: string; dot: string } => {
    switch (item.type) {
      case "consent":
        return {
          title:
            item.status === "expired"
              ? t("consentExpired", { bank: item.bank })
              : t("consentExpiring", { bank: item.bank, days: item.days }),
          href: `/accounts/bank/${item.connectionId}` as Href,
          action: t("renew"),
          dot: palette.critical,
        };
      case "income":
        return {
          title: t("income", { amount: money(item.amountCents, item.currency) }),
          detail: item.description,
          href: `/payday/new?transaction=${item.transactionId}` as Href,
          action: t("split"),
          dot: palette.good,
        };
      case "split":
        return {
          title:
            item.unassignedCents !== 0
              ? t("splitUnassigned", { amount: money(item.unassignedCents, item.currency) })
              : t("splitPending", { count: item.pendingLines }),
          href: `/payday/${item.incomeId}?step=${item.unassignedCents !== 0 ? 2 : 3}` as Href,
          action: t("resume"),
          dot: palette.accent,
        };
      case "overspent":
        return {
          title: t("overspent", { name: item.name, amount: money(-item.availableCents) }),
          href: `/accounts/envelope/${item.envelopeId}` as Href,
          action: t("cover"),
          dot: palette.critical,
        };
      case "categorize":
        return {
          title: t("categorize", { count: item.count }),
          href: "/transactions/review" as Href,
          action: t("start"),
          dot: palette.accent,
        };
      case "transfers":
        return {
          title: t("transfers", { count: item.count }),
          href: "/transactions/transfers" as Href,
          action: t("open"),
          dot: palette.warning,
        };
      case "balances":
        return {
          title: t("balances", { count: item.count }),
          href: "/accounts/balances" as Href,
          action: t("update"),
          dot: palette.warning,
        };
    }
  };

  return (
    <Card style={{ gap: 0 }}>
      <Text variant="heading" style={{ marginBottom: space.sm }}>
        {t("title", { count: items.length })}
      </Text>
      {items.map((item, index) => {
        const view = row(item);
        return (
          <View key={`${item.type}-${index}`}>
            {index > 0 ? <Divider /> : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: view.dot }} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={2} style={{ fontWeight: "600" }}>
                  {view.title}
                </Text>
                {view.detail ? (
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {view.detail}
                  </Text>
                ) : null}
              </View>
              <Button
                title={view.action}
                size="sm"
                variant={index === 0 ? "primary" : "secondary"}
                onPress={() => router.push(view.href)}
              />
            </View>
          </View>
        );
      })}
    </Card>
  );
}
