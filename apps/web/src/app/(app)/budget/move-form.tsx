"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { moveEnvelopeAction } from "@/app/actions/envelopes";
import { idleState } from "@/lib/action-state";
import { AmountInput, Button, Card, Field, Select } from "@/components/ui";
import { formatMoney, parseAmountToCents } from "@pocketly/domain/money";
import {
  moveSources,
  moveTargets,
  previewMove,
  type BudgetEnvelope,
} from "@pocketly/domain/budget";

/**
 * Spostamento libero tra due Pocket: da, a, importo. Come nel pannello
 * "Copri", prima di confermare si vede cosa cambia nelle due buste e se
 * nasce un giroconto da fare.
 */
export function MoveForm({
  envelopes,
  locale,
  date,
}: {
  envelopes: BudgetEnvelope[];
  locale: string;
  /** Oggi nel fuso dell'household: la data dello spostamento. */
  date: string;
}) {
  const t = useTranslations("budget");
  const tEnvelopes = useTranslations("envelopes");
  const tCommon = useTranslations("common");
  const [state, action, pending] = useActionState(moveEnvelopeAction, idleState);

  const sources = moveSources(envelopes);
  const [fromId, setFromId] = useState(sources[0]?.id ?? "");
  const [toId, setToId] = useState("");
  const [amountText, setAmountText] = useState("");

  const from = envelopes.find((envelope) => envelope.id === fromId);
  const targets = moveTargets(envelopes, fromId);
  const to = targets.find((envelope) => envelope.id === toId);
  const currency = from?.accountCurrency ?? "EUR";
  const amount = parseAmountToCents(amountText, currency) ?? 0;
  const money = (cents: number) => formatMoney(cents, currency, locale, { compact: true });
  const preview = from && to && amount > 0 ? previewMove(from, to, amount) : null;
  const groupOf = (envelope: BudgetEnvelope) =>
    envelope.kind === "virtual" ? t("virtualGroup") : envelope.mainAccountName;

  if (sources.length === 0) {
    return (
      <Card className="p-5">
        <h2 className="text-lg font-bold text-ink">{t("moveTitle")}</h2>
        <p className="mt-2 text-sm text-ink-secondary">{t("noSources")}</p>
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <h2 className="text-lg font-bold text-ink">{t("moveTitle")}</h2>
      <p className="mt-1 text-sm text-ink-secondary">{t("moveDesc")}</p>

      <form action={action} className="mt-4 space-y-3">
        <input type="hidden" name="currency" value={currency} />
        <input type="hidden" name="date" value={date} />

        <Field label={t("moveFrom")} htmlFor="move-from">
          <Select
            id="move-from"
            name="fromEnvelopeId"
            value={fromId}
            onChange={(event) => {
              setFromId(event.target.value);
              // La destinazione deve restare valida per la nuova fonte.
              if (event.target.value === toId) setToId("");
            }}
          >
            {groupOptions(sources, groupOf).map(([group, rows]) => (
              <optgroup key={group} label={group}>
                {rows.map((envelope) => (
                  <option key={envelope.id} value={envelope.id}>
                    {envelope.name} · {formatMoney(envelope.availableCents, envelope.accountCurrency, locale, { compact: true })}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>

        <Field label={t("moveTo")} htmlFor="move-to">
          <Select
            id="move-to"
            name="toEnvelopeId"
            value={to ? toId : ""}
            onChange={(event) => setToId(event.target.value)}
          >
            <option value="" disabled>
              {t("chooseTarget")}
            </option>
            {groupOptions(targets, groupOf).map(([group, rows]) => (
              <optgroup key={group} label={group}>
                {rows.map((envelope) => (
                  <option key={envelope.id} value={envelope.id}>
                    {envelope.name} · {money(envelope.availableCents)}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>

        <Field label={tCommon("amount")} htmlFor="move-amount">
          <AmountInput
            id="move-amount"
            name="amount"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
          />
        </Field>

        {preview && from && to ? (
          <dl className="space-y-1.5 rounded-card bg-surface-2 p-3.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="truncate text-ink-secondary">{from.name}</dt>
              <dd className="tabular shrink-0 font-semibold text-ink">
                {money(preview.fromBeforeCents)} → {money(preview.fromAfterCents)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="truncate text-ink-secondary">{to.name}</dt>
              <dd className="tabular shrink-0 font-semibold text-ink">
                {money(preview.toBeforeCents)} → {money(preview.toAfterCents)}
              </dd>
            </div>
            {preview.needsTransfer ? (
              <div className="flex justify-between gap-3 border-t border-border pt-1.5">
                <dt className="text-ink-secondary">{tEnvelopes("transferToDo")}</dt>
                <dd className="tabular text-right font-bold text-ink">
                  {from.name} → {to.name} {money(amount)}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {state.status === "error" ? (
          <p className="text-sm font-medium text-critical" role="alert">
            {tCommon("error")}
          </p>
        ) : null}
        {state.status === "success" ? (
          <p className="text-sm font-medium text-good" role="status">
            {state.messageKey === "budget.movedWithTransfer" ? t("movedWithTransfer") : t("moved")}
          </p>
        ) : null}

        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={pending || amount <= 0 || !from || !to}
        >
          {pending ? tCommon("saving") : t("moveAction", { amount: money(amount) })}
        </Button>
      </form>
    </Card>
  );
}

/** Opzioni raggruppate per conto principale, nell'ordine in cui arrivano. */
function groupOptions(
  rows: BudgetEnvelope[],
  groupOf: (envelope: BudgetEnvelope) => string,
): [string, BudgetEnvelope[]][] {
  const groups = new Map<string, BudgetEnvelope[]>();
  for (const row of rows) {
    const key = groupOf(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()];
}
