/**
 * Pannello "Copri da...", come quello del sito: si sceglie il Pocket da cui
 * spostare l'assegnato, si corregge l'importo e si vede prima cosa cambia
 * nei due Pocket. Se stanno su conti diversi nasce anche il giroconto da fare.
 */
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTranslations } from "use-intl";
import { formatMoney, parseAmountToCents, toMajor } from "@pocketly/domain/money";
import { today } from "@pocketly/domain/date";
import { useAction, type Coverage, type EnvelopeRow } from "@/data/queries";
import { api } from "@/lib/api";
import { radius, space, usePalette } from "@/lib/theme";
import { Button, Card, Divider, Field, Text } from "./ui";

/** Valore modificabile: numero semplice, senza simbolo di valuta. */
function plain(cents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(toMajor(cents, currency));
}

export function CoverPanel({
  envelope,
  coverage,
  locale,
  timeZone,
}: {
  envelope: Pick<EnvelopeRow, "id" | "name" | "overspentByCents" | "accountCurrency">;
  coverage: Coverage;
  locale: string;
  timeZone: string;
}) {
  const t = useTranslations("envelopes");
  const tCommon = useTranslations("common");
  const palette = usePalette();
  const currency = envelope.accountCurrency;
  const options = coverage.options;

  const [fromId, setFromId] = useState(options[0]?.envelopeId ?? "");
  const [amountText, setAmountText] = useState(plain(envelope.overspentByCents, currency, locale));
  const [status, setStatus] = useState<{ tone: "good" | "critical"; text: string } | null>(null);

  const amount = parseAmountToCents(amountText, currency) ?? 0;
  const source = options.find((option) => option.envelopeId === fromId);
  const money = (cents: number) => formatMoney(cents, currency, locale, { compact: true });

  const cover = useAction(() =>
    api.post<{ moveId: string; transferTodoId: string | null }>("/envelope-moves", {
      fromEnvelopeId: fromId,
      toEnvelopeId: envelope.id,
      amountCents: amount,
      reason: "overspend",
      date: today(timeZone),
    }),
  );

  async function submit() {
    if (!fromId || amount <= 0) {
      setStatus({ tone: "critical", text: tCommon("error") });
      return;
    }
    try {
      const result = await cover.mutateAsync(undefined);
      setStatus({ tone: "good", text: result.transferTodoId ? t("coveredWithTransfer") : t("covered") });
    } catch {
      setStatus({ tone: "critical", text: tCommon("error") });
    }
  }

  if (options.length === 0) {
    return (
      <Card>
        <Text variant="heading">{t("coverTitle", { amount: "" })}</Text>
        <Text variant="small" tone="secondary">
          {t("noCoverage")}
        </Text>
      </Card>
    );
  }

  return (
    <Card style={{ borderColor: palette.accent, borderWidth: 2 }}>
      <View style={{ gap: 4 }}>
        <Text variant="heading">{t("coverTitle", { amount: money(envelope.overspentByCents) })}</Text>
        <Text variant="small" tone="secondary">
          {t("coverDesc")}
        </Text>
      </View>

      <View style={{ gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={t("coverFrom")}>
        {options.slice(0, 5).map((option) => {
          const selected = option.envelopeId === fromId;
          return (
            <Pressable
              key={option.envelopeId}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => setFromId(option.envelopeId)}
              style={{
                flexDirection: "row",
                gap: space.md,
                padding: 14,
                borderRadius: radius.card,
                borderWidth: StyleSheet.hairlineWidth * 2,
                borderColor: selected ? palette.accent : palette.border,
                backgroundColor: selected ? palette.accentSoft : palette.surface1,
              }}
            >
              <View
                style={{
                  width: 18,
                  height: 18,
                  marginTop: 2,
                  borderRadius: 9,
                  borderWidth: 2,
                  borderColor: selected ? palette.accent : palette.borderStrong,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {selected ? (
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent }} />
                ) : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
                  <Text style={{ fontWeight: "700", flex: 1 }} numberOfLines={1}>
                    {option.name}
                  </Text>
                  <Text numeric style={{ fontWeight: "700" }}>
                    {money(option.availableCents)}
                  </Text>
                </View>
                <Text variant="caption" tone={option.discouraged ? "warning" : "muted"}>
                  {option.discouraged
                    ? t("discouraged")
                    : option.needsTransfer
                      ? `${t(`kinds.${option.kind}`)} · ${t("needsTransfer")}`
                      : `${t(`kinds.${option.kind}`)} · ${t("sameAccount")}`}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <Field
        label={tCommon("amount")}
        value={amountText}
        onChangeText={setAmountText}
        keyboardType="decimal-pad"
      />

      {source && amount > 0 ? (
        <View style={{ gap: 6, padding: 14, borderRadius: radius.card, backgroundColor: palette.surface2 }}>
          <PreviewLine
            label={envelope.name}
            value={`${money(-envelope.overspentByCents)} → ${money(amount - envelope.overspentByCents)}`}
          />
          <PreviewLine
            label={source.name}
            value={`${money(source.availableCents)} → ${money(source.availableCents - amount)}`}
          />
          {source.needsTransfer ? (
            <>
              <Divider />
              <PreviewLine
                label={t("transferToDo")}
                value={`${source.name} → ${envelope.name} ${money(amount)}`}
                strong
              />
            </>
          ) : null}
        </View>
      ) : null}

      {status ? (
        <Text variant="small" tone={status.tone} style={{ fontWeight: "600" }}>
          {status.text}
        </Text>
      ) : null}

      <Button
        title={
          cover.isPending
            ? tCommon("saving")
            : t("coverAction", { amount: money(amount), name: source?.name ?? "" })
        }
        disabled={cover.isPending || amount <= 0}
        onPress={() => void submit()}
      />

      <Text variant="caption" tone="muted" style={{ textAlign: "center" }}>
        {t("leaveUncovered")}
      </Text>
    </Card>
  );
}

function PreviewLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
      <Text variant="small" tone="secondary" style={{ flexShrink: 1 }}>
        {label}
      </Text>
      <Text variant="small" numeric style={{ fontWeight: strong ? "800" : "600", flexShrink: 1, textAlign: "right" }}>
        {value}
      </Text>
    </View>
  );
}
