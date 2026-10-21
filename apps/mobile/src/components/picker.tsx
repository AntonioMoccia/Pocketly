/**
 * Selettore: un campo che apre un foglio con le opzioni, con ricerca quando
 * sono tante. Serve per categorie, conti, Pocket, modelli.
 */
import { useMemo, useState } from "react";
import { FlatList, Modal, Pressable, TextInput, View } from "react-native";
import { useTranslations } from "use-intl";
import { radius, space, usePalette } from "@/lib/theme";
import { Button, Divider, Icon, Text } from "./ui";

export type PickerOption = {
  value: string;
  label: string;
  detail?: string;
  /** Intestazione del gruppo: le opzioni con lo stesso gruppo stanno vicine. */
  group?: string;
};

export function Picker({
  label,
  value,
  options,
  onChange,
  placeholder,
  allowNone,
  noneLabel,
  disabled,
}: {
  label?: string;
  value: string | null;
  options: PickerOption[];
  onChange: (value: string | null) => void;
  placeholder?: string;
  allowNone?: boolean;
  noneLabel?: string;
  disabled?: boolean;
}) {
  const t = useTranslations("common");
  const palette = usePalette();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find((option) => option.value === value) ?? null;

  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    const rows = text
      ? options.filter((option) =>
          `${option.label} ${option.detail ?? ""} ${option.group ?? ""}`.toLowerCase().includes(text),
        )
      : options;
    return allowNone ? [{ value: "", label: noneLabel ?? t("none") }, ...rows] : rows;
  }, [allowNone, noneLabel, options, query, t]);

  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Text variant="small" tone="secondary" style={{ fontWeight: "600" }}>
          {label}
        </Text>
      ) : null}
      <Pressable
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={{
          borderWidth: 1,
          borderColor: palette.borderStrong,
          backgroundColor: palette.surface1,
          borderRadius: radius.field,
          paddingHorizontal: 14,
          paddingVertical: 12,
          flexDirection: "row",
          alignItems: "center",
          gap: space.sm,
          opacity: disabled ? 0.55 : 1,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text tone={selected ? "ink" : "muted"} numberOfLines={1}>
            {selected?.label ?? (value === null && allowNone && noneLabel ? noneLabel : placeholder ?? "—")}
          </Text>
          {selected?.detail ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {selected.detail}
            </Text>
          ) : null}
        </View>
        <Icon name="chevron.up.chevron.down" size={14} color={palette.inkMuted} fallback="▾" />
      </Pressable>

      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: palette.surface, paddingTop: space.lg }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: space.lg,
              gap: space.md,
            }}
          >
            <Text variant="heading" style={{ flex: 1 }} numberOfLines={1}>
              {label ?? placeholder ?? ""}
            </Text>
            <Button title={t("close")} variant="ghost" size="sm" onPress={() => setOpen(false)} />
          </View>
          {options.length > 8 ? (
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t("search")}
              placeholderTextColor={palette.inkMuted}
              autoCorrect={false}
              style={{
                margin: space.lg,
                marginBottom: 0,
                borderWidth: 1,
                borderColor: palette.borderStrong,
                backgroundColor: palette.surface1,
                color: palette.ink,
                borderRadius: radius.field,
                paddingHorizontal: 14,
                paddingVertical: 10,
                fontSize: 16,
              }}
            />
          ) : null}
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.value || "__none"}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: space.lg, paddingBottom: 60 }}
            ItemSeparatorComponent={Divider}
            renderItem={({ item, index }) => {
              const previous = filtered[index - 1];
              const showGroup = item.group && item.group !== previous?.group;
              const active = (item.value || null) === value;
              return (
                <View>
                  {showGroup ? (
                    <Text variant="eyebrow" tone="muted" style={{ paddingTop: space.md }}>
                      {item.group}
                    </Text>
                  ) : null}
                  <Pressable
                    onPress={() => {
                      onChange(item.value || null);
                      setOpen(false);
                      setQuery("");
                    }}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      gap: space.md,
                      paddingVertical: 14,
                      opacity: pressed ? 0.6 : 1,
                    })}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: active ? "700" : "400" }}>{item.label}</Text>
                      {item.detail ? (
                        <Text variant="caption" tone="muted">
                          {item.detail}
                        </Text>
                      ) : null}
                    </View>
                    {active ? <Icon name="checkmark" size={16} color={palette.accent} fallback="✓" /> : null}
                  </Pressable>
                </View>
              );
            }}
          />
        </View>
      </Modal>
    </View>
  );
}
