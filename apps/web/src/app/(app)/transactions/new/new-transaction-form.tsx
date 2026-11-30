"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { createTransactionAction } from "@/app/actions/transactions";
import { idleState } from "@/lib/action-state";
import { AmountInput, Button, Card, Field, Input, Select, Textarea, cn } from "@/components/ui";
import { GroupedPicker } from "@/components/grouped-picker";

type AccountOption = { id: string; name: string; home: string; mainAccountName: string };
type CategoryOption = { id: string; name: string; kind: "expense" | "income" | "transfer"; defaultEnvelopeId: string | null };
type EnvelopeOption = { id: string; name: string; home: string; mainAccountName: string; color: number };

/**
 * Uscita o entrata, quanto, dove e con quali soldi. La categoria propone il
 * suo Pocket, come quando si categorizza un movimento importato; il Pocket si
 * sceglie solo tra quelli del conto del movimento.
 */
export function NewTransactionForm({
  today,
  initialKind,
  initialAccountId,
  accounts,
  categories,
  envelopes,
}: {
  today: string;
  initialKind: "expense" | "income";
  initialAccountId: string;
  accounts: AccountOption[];
  categories: CategoryOption[];
  envelopes: EnvelopeOption[];
}) {
  const t = useTranslations("transactions");
  const tCommon = useTranslations("common");
  const tErrors = useTranslations("errors");
  const [state, action, pending] = useActionState(createTransactionAction, idleState);

  const [kind, setKind] = useState(initialKind);
  const [accountId, setAccountId] = useState(initialAccountId);
  const [categoryId, setCategoryId] = useState("");
  const [envelopeId, setEnvelopeId] = useState("");
  const [touchedEnvelope, setTouchedEnvelope] = useState(false);

  const home = accounts.find((account) => account.id === accountId)?.home ?? accountId;
  const pockets = envelopes.filter((envelope) => envelope.home === home);
  const inFamily = (id: string | null | undefined) => Boolean(id && pockets.some((envelope) => envelope.id === id));
  const relevant = categories.filter((category) =>
    kind === "income" ? category.kind !== "expense" : category.kind !== "income",
  );

  // Il Pocket proposto segue la categoria finche non lo scegli tu.
  const selected = categories.find((category) => category.id === categoryId);
  const proposed = inFamily(selected?.defaultEnvelopeId) ? selected!.defaultEnvelopeId! : "";
  const effectiveEnvelopeId = touchedEnvelope ? (inFamily(envelopeId) ? envelopeId : "") : proposed;

  // Le chiavi di errore note hanno un testo; le altre un messaggio generico.
  const errorText =
    state.status !== "error"
      ? null
      : state.messageKey === "errors.invalidAmount"
        ? tErrors("invalidAmount")
        : state.messageKey === "transactions.descriptionRequired"
          ? t("descriptionRequired")
          : state.messageKey === "errors.accountNotFound"
            ? tErrors("accountNotFound")
            : tCommon("error");

  if (accounts.length === 0) {
    return (
      <Card className="p-5">
        <p className="text-ink-secondary">{t("newNoAccounts")}</p>
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <form action={action} className="space-y-4">
        <input type="hidden" name="kind" value={kind} />

        <fieldset>
          <legend className="sr-only">{t("newKind")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["expense", "income"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                onClick={() => {
                  setKind(value);
                  setCategoryId("");
                }}
                className={cn(
                  "h-11 rounded-full border text-sm font-semibold transition-colors",
                  kind === value
                    ? value === "income"
                      ? "border-good bg-good-soft text-ink"
                      : "border-accent bg-accent-soft text-accent-ink"
                    : "border-border bg-surface-1 text-ink-secondary hover:border-border-strong",
                )}
              >
                {value === "income" ? t("newIncome") : t("newExpense")}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <Field label={t("newAmount")} htmlFor="amount">
            <AmountInput id="amount" name="amount" placeholder="0,00" required autoFocus />
          </Field>
          <Field label={t("newDate")} htmlFor="date">
            <Input id="date" name="date" type="date" defaultValue={today} max={today} required />
          </Field>
        </div>

        <Field label={t("newDescription")} htmlFor="description">
          <Input
            id="description"
            name="description"
            required
            maxLength={200}
            placeholder={kind === "income" ? t("newDescriptionIncomePlaceholder") : t("newDescriptionPlaceholder")}
          />
        </Field>

        <Field label={kind === "income" ? t("newAccountIncome") : t("newAccount")} htmlFor="accountId">
          <Select
            id="accountId"
            name="accountId"
            value={accountId}
            onChange={(event) => {
              setAccountId(event.target.value);
              setTouchedEnvelope(false);
            }}
          >
            {[...new Set(accounts.map((account) => account.mainAccountName))].map((group) => (
              <optgroup key={group} label={group}>
                {accounts
                  .filter((account) => account.mainAccountName === group)
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
        </Field>

        <Field label={t("category")} htmlFor="categoryId">
          <Select id="categoryId" name="categoryId" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">{t("noCategory")}</option>
            {relevant.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </Field>

        {kind === "expense" ? (
          <div className="rounded-card border border-border p-3.5">
            <p className="text-xs text-ink-muted">{t("newEnvelope")}</p>
            <GroupedPicker
              name="envelopeId"
              value={effectiveEnvelopeId || null}
              onChange={(id) => {
                setTouchedEnvelope(true);
                setEnvelopeId(id ?? "");
              }}
              options={pockets}
              placeholder={t("noEnvelope")}
              className="mt-1.5"
              aria-label={t("envelope")}
            />
            {!touchedEnvelope && proposed && selected ? (
              <p className="mt-1.5 text-xs text-ink-muted">{t("envelopeDefaultOf", { category: selected.name })}</p>
            ) : null}
          </div>
        ) : (
          <p className="rounded-card bg-surface-2 p-3.5 text-sm text-ink-secondary">{t("newIncomeHelp")}</p>
        )}

        <Field label={t("newNote")} htmlFor="note">
          <Textarea id="note" name="note" maxLength={500} />
        </Field>

        {errorText ? (
          <p className="text-sm font-medium text-critical" role="alert">
            {errorText}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {kind === "income" ? (
            <Button type="submit" name="then" value="split" size="lg" disabled={pending} className="flex-1">
              {pending ? tCommon("saving") : t("newSaveAndSplit")}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="lg"
            variant={kind === "income" ? "secondary" : "primary"}
            disabled={pending}
            className="flex-1"
          >
            {pending ? tCommon("saving") : t("newSave")}
          </Button>
        </div>
        <p className="text-xs text-ink-muted">{t("newMergeHelp")}</p>
      </form>
    </Card>
  );
}
