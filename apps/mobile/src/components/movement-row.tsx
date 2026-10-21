/**
 * Una riga di movimento: data breve, descrizione, categoria o Pocket,
 * importo. La stessa nelle liste di conti, buste e movimenti.
 */
import { Pressable, View } from "react-native";
import { router, type Href } from "expo-router";
import { useTranslations } from "use-intl";
import { formatMoney } from "@pocketly/domain/money";
import type { TransactionRow } from "@/data/queries";
import { pocketTone, space } from "@/lib/theme";
import { Text } from "./ui";

export function shortDate(value: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${value}T00:00:00Z`),
  );
}

export function MovementRow({
  row,
  locale,
  showDate = true,
  showAccount = false,
}: {
  row: TransactionRow;
  locale: string;
  showDate?: boolean;
  showAccount?: boolean;
}) {
  const t = useTranslations("accounts");
  const income = row.amount > 0;
  const detail = [
    row.transferGroupId ? t("movementTransfer") : (row.categoryName ?? t("movementUncategorized")),
    row.envelopeName,
    showAccount ? row.accountName : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Pressable
      onPress={() => router.push(`/transactions/${row.id}` as Href)}
      style={({ pressed }) => [
        { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md },
        pressed && { opacity: 0.6 },
      ]}
    >
      {showDate ? (
        <Text variant="caption" tone="muted" style={{ width: 48 }}>
          {shortDate(row.date, locale)}
        </Text>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontWeight: "600" }}>
          {row.description}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {row.envelopeId ? (
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: pocketTone(row.envelopeId).ink,
              }}
            />
          ) : null}
          <Text
            variant="caption"
            tone={!row.categoryName && !row.transferGroupId ? "accent" : "muted"}
            numberOfLines={1}
            style={{ flex: 1 }}
          >
            {detail}
          </Text>
        </View>
      </View>
      <Text
        numeric
        tone={row.transferGroupId ? "muted" : income ? "good" : "ink"}
        style={{ fontWeight: "700" }}
      >
        {formatMoney(row.amount, row.currency, locale, { showSign: income })}
      </Text>
    </Pressable>
  );
}
