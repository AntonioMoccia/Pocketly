/**
 * Campo data con il selettore nativo (DateTimePicker di @expo/ui, incluso in
 * Expo Go). Il valore resta una data ISO "YYYY-MM-DD", come nell'API: la
 * conversione usa l'ora locale, cosi il giorno scelto non slitta col fuso.
 * Su iOS il selettore compatto sta nella riga; su Android si tocca la data e
 * si apre la finestra di scelta.
 */
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { formatDate } from "@pocketly/domain/date";
import { useMe } from "@/lib/session";
import { radius, usePalette } from "@/lib/theme";
import { Text } from "./ui";

function toDate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year!, (month ?? 1) - 1, day ?? 1);
}

function toIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function DateField({
  label,
  value,
  onChange,
  minimumDate,
  maximumDate,
  disabled,
  hint,
}: {
  label?: string;
  /** Data ISO "YYYY-MM-DD". */
  value: string;
  onChange: (value: string) => void;
  /** Date ISO limite, se servono. */
  minimumDate?: string;
  maximumDate?: string;
  disabled?: boolean;
  hint?: string;
}) {
  const { locale } = useMe();
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const limits = {
    minimumDate: minimumDate ? toDate(minimumDate) : undefined,
    maximumDate: maximumDate ? toDate(maximumDate) : undefined,
  };

  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          minHeight: 48,
          paddingHorizontal: 14,
          borderRadius: radius.field,
          borderWidth: 1,
          borderColor: palette.borderStrong,
          backgroundColor: palette.surface1,
        }}
      >
        {label ? (
          <Text variant="small" tone="secondary" style={{ fontWeight: "600", flexShrink: 1 }}>
            {label}
          </Text>
        ) : null}
        {Platform.OS === "ios" ? (
          <DateTimePicker
            value={toDate(value)}
            mode="date"
            display="compact"
            accentColor={palette.accent}
            disabled={disabled}
            onValueChange={(_event, date) => onChange(toIso(date))}
            {...limits}
          />
        ) : (
          <Pressable disabled={disabled} onPress={() => setOpen(true)} hitSlop={8}>
            <Text style={{ color: palette.accent, fontWeight: "600" }}>{formatDate(value, locale)}</Text>
          </Pressable>
        )}
      </View>
      {Platform.OS !== "ios" && open ? (
        <DateTimePicker
          value={toDate(value)}
          mode="date"
          presentation="dialog"
          accentColor={palette.accent}
          onValueChange={(_event, date) => {
            setOpen(false);
            onChange(toIso(date));
          }}
          onDismiss={() => setOpen(false)}
          {...limits}
        />
      ) : null}
      {hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
