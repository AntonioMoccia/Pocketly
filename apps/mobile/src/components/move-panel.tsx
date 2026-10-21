/**
 * Spostamento libero tra due Pocket, come il modulo della pagina Budget del
 * sito: da, a, importo, e prima di confermare cosa cambia nelle due buste e
 * se nasce un giroconto da fare.
 */
import { useState } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { formatMoney, parseAmountToCents } from "@pocketly/domain/money";
import { today } from "@pocketly/domain/date";
import { moveSources, moveTargets, previewMove } from "@pocketly/domain/budget";
import { useAction, type EnvelopeRow } from "@/data/queries";
import { api } from "@/lib/api";
import { radius, space, usePalette } from "@/lib/theme";
import { Picker } from "./picker";
import { Button, Card, Divider, Field, Text } from "./ui";

export function MovePanel({
  envelopes,
  locale,
  timeZone,
}: {
  envelopes: EnvelopeRow[];
  locale: string;
  timeZone: string;
}) {
  const t = useTranslations("budget");
  const tEnvelopes = useTranslations("envelopes");
  const tCommon = useTranslations("common");
  const palette = usePalette();

  const sources = moveSources(envelopes);
  const [fromId, setFromId] = useState(sources[0]?.id ?? "");
  const [toId, setToId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState("");
  const [status, setStatus] = useState<{ tone: "good" | "critical"; text: string } | null>(null);

  const from = envelopes.find((envelope) => envelope.id === fromId);
  const targets = moveTargets(envelopes, fromId);
  const to = targets.find((envelope) => envelope.id === toId);
  const currency = from?.accountCurrency ?? "EUR";
  const amount = parseAmountToCents(amountText, currency) ?? 0;
  const money = (cents: number) => formatMoney(cents, currency, locale, { compact: true });
  const preview = from && to && amount > 0 ? previewMove(from, to, amount) : null;
  const groupOf = (envelope: EnvelopeRow) =>
    envelope.kind === "virtual" ? t("virtualGroup") : envelope.mainAccountName;

  const move = useAction(() =>
    api.post<{ moveId: string; transferTodoId: string | null }>("/envelope-moves", {
      fromEnvelopeId: fromId,
      toEnvelopeId: toId,
      amountCents: amount,
      reason: "manual",
      date: today(timeZone),
    }),
  );

  async function submit() {
    if (!from || !to || amount <= 0) {
      setStatus({ tone: "critical", text: tCommon("error") });
      return;
    }
    try {
      const result = await move.mutateAsync(undefined);
      setStatus({ tone: "good", text: result.transferTodoId ? t("movedWithTransfer") : t("moved") });
    } catch {
      setStatus({ tone: "critical", text: tCommon("error") });
    }
  }

  if (sources.length === 0) {
    return (
      <Card>
        <Text variant="heading">{t("moveTitle")}</Text>
        <Text variant="small" tone="secondary">
          {t("noSources")}
        </Text>
      </Card>
    );
  }

  return (
    <Card>
      <View style={{ gap: 4 }}>
        <Text variant="heading">{t("moveTitle")}</Text>
        <Text variant="small" tone="secondary">
          {t("moveDesc")}
        </Text>
      </View>

      <Picker
        label={t("moveFrom")}
        value={fromId}
        options={sources.map((envelope) => ({
          value: envelope.id,
          label: envelope.name,
          detail: formatMoney(envelope.availableCents, envelope.accountCurrency, locale, { compact: true }),
          group: groupOf(envelope),
        }))}
        onChange={(value) => {
          setFromId(value ?? "");
          // La destinazione deve restare valida per la nuova fonte.
          if (value === toId) setToId(null);
        }}
      />

      <Picker
        label={t("moveTo")}
        value={to ? to.id : null}
        placeholder={t("chooseTarget")}
        options={targets.map((envelope) => ({
          value: envelope.id,
          label: envelope.name,
          detail: money(envelope.availableCents),
          group: groupOf(envelope),
        }))}
        onChange={setToId}
      />

      <Field
        label={tCommon("amount")}
        value={amountText}
        onChangeText={setAmountText}
        keyboardType="decimal-pad"
      />

      {preview && from && to ? (
        <View style={{ gap: 6, padding: 14, borderRadius: radius.card, backgroundColor: palette.surface2 }}>
          <PreviewLine
            label={from.name}
            value={`${money(preview.fromBeforeCents)} → ${money(preview.fromAfterCents)}`}
          />
          <PreviewLine
            label={to.name}
            value={`${money(preview.toBeforeCents)} → ${money(preview.toAfterCents)}`}
          />
          {preview.needsTransfer ? (
            <>
              <Divider />
              <PreviewLine
                label={tEnvelopes("transferToDo")}
                value={`${from.name} → ${to.name} ${money(amount)}`}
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
        title={move.isPending ? tCommon("saving") : t("moveAction", { amount: money(amount) })}
        disabled={move.isPending || amount <= 0 || !from || !to}
        onPress={() => void submit()}
      />
    </Card>
  );
}

function PreviewLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
      <Text variant="small" tone="secondary" style={{ flexShrink: 1 }}>
        {label}
      </Text>
      <Text
        variant="small"
        numeric
        style={{ fontWeight: strong ? "800" : "600", flexShrink: 1, textAlign: "right" }}
      >
        {value}
      </Text>
    </View>
  );
}
