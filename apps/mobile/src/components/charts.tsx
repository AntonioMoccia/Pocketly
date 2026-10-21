/**
 * Grafici minimi, fatti di View: barra per categoria e colonne mensili.
 * Nessuna libreria nativa, cosi l'app gira anche in Expo Go.
 */
import { View } from "react-native";
import { formatMoney } from "@pocketly/domain/money";
import { radius, space, usePalette } from "@/lib/theme";
import { Text } from "./ui";

const CATEGORY_COLORS = ["#e8552f", "#7155d6", "#2e9e6e", "#d9941f", "#1c7fc4"];

export function CategoryBar({
  slices,
  currency,
  locale,
  emptyLabel,
}: {
  slices: { key: string; label: string; value: number; colorIndex: number }[];
  currency: string;
  locale: string;
  emptyLabel: string;
}) {
  const palette = usePalette();
  const positive = slices.filter((slice) => slice.value > 0);
  const total = positive.reduce((sum, slice) => sum + slice.value, 0);
  if (total <= 0) {
    return (
      <Text variant="small" tone="muted">
        {emptyLabel}
      </Text>
    );
  }
  return (
    <View style={{ gap: space.md }}>
      <View
        style={{
          flexDirection: "row",
          height: 12,
          borderRadius: radius.pill,
          overflow: "hidden",
          backgroundColor: palette.surface2,
          gap: 2,
        }}
      >
        {positive.map((slice) => (
          <View
            key={slice.key}
            style={{
              flex: slice.value / total,
              backgroundColor: CATEGORY_COLORS[slice.colorIndex % CATEGORY_COLORS.length],
            }}
          />
        ))}
      </View>
      <View style={{ gap: 6 }}>
        {slices.map((slice) => (
          <View key={slice.key} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <View
              style={{
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: CATEGORY_COLORS[slice.colorIndex % CATEGORY_COLORS.length],
              }}
            />
            <Text variant="small" tone="secondary" style={{ flex: 1 }}>
              {slice.label}
            </Text>
            <Text variant="small" numeric style={{ fontWeight: "600" }}>
              {formatMoney(slice.value, currency, locale, { compact: true })}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function MonthlyTrend({
  points,
  locale,
  emptyLabel,
}: {
  points: { date: string; total: number }[];
  locale: string;
  emptyLabel: string;
}) {
  const palette = usePalette();
  if (points.length === 0) {
    return (
      <Text variant="small" tone="muted">
        {emptyLabel}
      </Text>
    );
  }
  const max = Math.max(...points.map((point) => Math.abs(point.total)), 1);
  const month = (value: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(
      new Date(`${value}T00:00:00Z`),
    );
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: space.sm, height: 120 }}>
      {points.map((point, index) => (
        <View key={point.date} style={{ flex: 1, alignItems: "center", gap: 6 }}>
          <View
            style={{
              width: "100%",
              height: Math.max(4, (Math.abs(point.total) / max) * 90),
              borderRadius: 8,
              backgroundColor: index === points.length - 1 ? palette.accent : palette.accentSoft,
            }}
          />
          <Text variant="caption" tone="muted">
            {month(point.date)}
          </Text>
        </View>
      ))}
    </View>
  );
}
