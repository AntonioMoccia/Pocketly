"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { startPaydayAction } from "@/app/actions/payday";
import { idleState } from "@/lib/action-state";
import { AmountInput, Button, Card, Field, Input, Select } from "@/components/ui";
import { GroupedPicker } from "@/components/grouped-picker";
import { INCOME_KINDS, type IncomeKind } from "@pocketly/domain/income";

type Template = {
  id: string;
  name: string;
  isDefault: boolean;
  incomeKind: IncomeKind | null;
  lineCount: number;
};

/** Valori di partenza: da un movimento importato o dal saldo di un Pocket. */
export type StartPrefill = {
  amount: string;
  date: string;
  accountId: string | null;
  kind: IncomeKind;
  note: string;
  /** Movimenti in entrata da ripartire: piu di uno se accorpati. */
  transactionIds: string[];
  /** Elenco da mostrare quando le entrate sono piu di una. */
  items?: { id: string; label: string; amount: string; account: string }[];
  totalLabel?: string;
};

/**
 * Passo 1: quanto e arrivato, quando, e con quale modello dividerlo. Il
 * modello segue il tipo di entrata finche l'utente non lo sceglie a mano.
 */
export function StartPaydayForm({
  today,
  baseCurrency,
  templates,
  accounts,
  prefill,
}: {
  today: string;
  baseCurrency: string;
  templates: Template[];
  accounts: { id: string; name: string; mainAccountName: string }[];
  prefill?: StartPrefill;
}) {
  const t = useTranslations("payday");
  const tCommon = useTranslations("common");
  const [state, action, pending] = useActionState(startPaydayAction, idleState);

  const templateFor = (kind: IncomeKind) =>
    templates.find((template) => template.incomeKind === kind) ??
    templates.find((template) => template.isDefault) ??
    null;

  const [kind, setKind] = useState<IncomeKind>(prefill?.kind ?? "salary");
  const [templateId, setTemplateId] = useState(
    templateFor(prefill?.kind ?? "salary")?.id ?? "none",
  );
  const [touchedTemplate, setTouchedTemplate] = useState(false);
  // Un'entrata arriva sempre su un conto: si propone il primo, si cambia.
  const [accountId, setAccountId] = useState<string | null>(prefill?.accountId ?? accounts[0]?.id ?? null);

  const suggested = templateFor(kind);

  return (
    <Card className="p-5">
      <h2 className="text-lg font-bold text-ink">{t("step1")}</h2>
      <p className="mt-1 text-sm text-ink-secondary">{t("step1Desc")}</p>

      <form action={action} className="mt-4 space-y-4">
        {prefill?.transactionIds.map((id) => (
          <input key={id} type="hidden" name="transactionIds" value={id} />
        ))}
        {prefill?.items ? (
          <div className="rounded-card bg-surface-2 p-4">
            <p className="font-semibold text-ink">{t("mergedTitle")}</p>
            <p className="mt-0.5 text-sm text-ink-secondary">
              {t("mergedDesc", { count: prefill.items.length, total: prefill.totalLabel ?? "" })}
            </p>
            <ul className="mt-2 divide-y divide-border text-sm">
              {prefill.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0 truncate text-ink">
                    {item.label} <span className="text-ink-muted">· {item.account}</span>
                  </span>
                  <span className="tabular shrink-0 font-semibold text-ink">{item.amount}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {prefill?.note ? <input type="hidden" name="note" value={prefill.note} /> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("incomeAmount")}
            htmlFor="payday-amount"
            error={state.fieldErrors?.amount ? t("invalidAmount") : undefined}
          >
            <AmountInput
              id="payday-amount"
              name="amount"
              required
              placeholder="0,00"
              defaultValue={prefill?.amount}
              aria-invalid={Boolean(state.fieldErrors?.amount)}
            />
          </Field>

          <Field label={t("incomeDate")} htmlFor="payday-date">
            <Input
              id="payday-date"
              name="date"
              type="date"
              defaultValue={prefill?.date ?? today}
              required
            />
          </Field>
        </div>

        <input type="hidden" name="currency" value={baseCurrency} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("incomeKind")} htmlFor="payday-kind">
            <Select
              id="payday-kind"
              name="kind"
              value={kind}
              onChange={(event) => {
                const next = event.target.value as IncomeKind;
                setKind(next);
                if (!touchedTemplate) setTemplateId(templateFor(next)?.id ?? "none");
              }}
            >
              {INCOME_KINDS.map((value) => (
                <option key={value} value={value}>
                  {t(`kinds.${value}`)}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t("incomeAccount")} htmlFor="payday-account">
            <GroupedPicker
              id="payday-account"
              name="accountId"
              value={accountId}
              onChange={setAccountId}
              options={accounts}
              placeholder={tCommon("none")}
              aria-label={t("incomeAccount")}
            />
          </Field>
        </div>

        <Field
          label={t("template")}
          htmlFor="payday-template"
          hint={suggested ? t("templateSuggestedHint", { name: suggested.name }) : t("templateMissingHint")}
        >
          <Select
            id="payday-template"
            name="templateId"
            value={templateId}
            onChange={(event) => {
              setTouchedTemplate(true);
              setTemplateId(event.target.value);
            }}
          >
            <option value="none">{t("templateNone")}</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name} ({template.lineCount})
              </option>
            ))}
          </Select>
        </Field>

        {state.status === "error" && !state.fieldErrors ? (
          <p className="text-sm font-medium text-critical" role="alert">
            {state.messageKey === "payday.alreadySplit" ? t("alreadySplit") : t("startFailed")}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" name="mode" value="wizard" size="lg" disabled={pending}>
            {pending ? tCommon("saving") : t("start")}
          </Button>
          <Button
            type="submit"
            name="mode"
            value="quick"
            size="lg"
            variant="secondary"
            disabled={pending || templateId === "none"}
          >
            {t("startQuick")}
          </Button>
        </div>
        <p className="text-xs text-ink-muted">{t("startQuickHelp")}</p>
      </form>
    </Card>
  );
}
