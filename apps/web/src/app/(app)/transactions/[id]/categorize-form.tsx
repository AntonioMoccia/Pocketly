"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  categorizeAction,
  deleteTransactionAction,
  ignoreTransactionAction,
} from "@/app/actions/transactions";
import { ConfirmButton } from "@/components/confirm-button";
import { idleState } from "@/lib/action-state";
import { Badge, Button, Card, Checkbox, Select, cn } from "@/components/ui";
import { GroupedPicker } from "@/components/grouped-picker";
import { formatMoney } from "@pocketly/domain/money";

type Category = {
  id: string;
  name: string;
  kind: "expense" | "income" | "transfer";
  defaultEnvelopeId: string | null;
};

type Envelope = {
  id: string;
  name: string;
  kind: "real" | "virtual";
  accountName: string;
  mainAccountName: string;
  color: number;
  availableCents: number;
};

/**
 * Categorizzazione di un movimento: la categoria dice cosa hai comprato, la
 * busta con quali soldi. La busta predefinita della categoria si applica da
 * sola, ma resta sempre cambiabile: sono due assi indipendenti.
 */
export function CategorizeForm({
  transaction,
  categories,
  envelopes,
  suggestion,
  locale,
  nextId,
  inQueue = false,
  suggestedCategoryId = null,
  suggestedEnvelopeId = null,
  canWrite = true,
}: {
  transaction: {
    id: string;
    description: string;
    counterparty: string | null;
    amount: number;
    currency: string;
    date: string;
    dateLabel: string;
    accountName: string;
    categoryId: string | null;
    envelopeId: string | null;
    ignored: boolean;
    isTransfer: boolean;
  };
  categories: Category[];
  envelopes: Envelope[];
  suggestion: { value: string; wouldMatch: number } | null;
  locale: string;
  nextId: string | null;
  /** Fa parte della coda guidata: dopo il salvataggio si va avanti. */
  inQueue?: boolean;
  /** Categoria e Pocket dell'ultimo movimento simile: proposti, si cambiano. */
  suggestedCategoryId?: string | null;
  suggestedEnvelopeId?: string | null;
  /** Il viewer vede categoria e Pocket ma non li cambia. Come nell'app. */
  canWrite?: boolean;
}) {
  const t = useTranslations("transactions");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [state, action, pending] = useActionState(categorizeAction, idleState);

  const [categoryId, setCategoryId] = useState(transaction.categoryId ?? suggestedCategoryId ?? "");
  const [envelopeId, setEnvelopeId] = useState(transaction.envelopeId ?? suggestedEnvelopeId ?? "");
  const [touchedEnvelope, setTouchedEnvelope] = useState(false);

  const relevant = categories.filter((category) =>
    transaction.amount > 0 ? category.kind !== "expense" : category.kind !== "income",
  );
  // Le prime quattro come pillole, il resto nella tendina: la maggior parte
  // delle spese cade in poche categorie ricorrenti.
  const quick = relevant.slice(0, 4);

  const selected = categories.find((category) => category.id === categoryId);
  const effectiveEnvelopeId =
    touchedEnvelope || envelopeId ? envelopeId : (selected?.defaultEnvelopeId ?? "");
  const envelope = envelopes.find((row) => row.id === effectiveEnvelopeId);

  function choose(id: string) {
    setCategoryId(id);
    if (!touchedEnvelope) {
      const category = categories.find((row) => row.id === id);
      setEnvelopeId(category?.defaultEnvelopeId ?? "");
    }
  }

  return (
    <Card className="p-5">
      <div className="text-center">
        <p
          className={cn(
            "tabular text-4xl font-extrabold",
            transaction.amount > 0 ? "text-good" : "text-ink",
          )}
        >
          {formatMoney(transaction.amount, transaction.currency, locale)}
        </p>
        <p className="mt-1 text-lg font-semibold text-ink">{transaction.description}</p>
        <p className="text-sm text-ink-muted">
          {transaction.dateLabel} · {transaction.accountName}
        </p>
        {transaction.isTransfer ? (
          <Badge tone="neutral" className="mt-2">
            {t("transferExcluded")}
          </Badge>
        ) : null}
      </div>

      <form action={action} className="mt-5 space-y-4">
        <input type="hidden" name="transactionId" value={transaction.id} />

        <fieldset disabled={!canWrite}>
          <legend className="text-sm font-medium text-ink-secondary">{t("category")}</legend>
          {canWrite ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {quick.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => choose(category.id)}
                  className={cn(
                    "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                    categoryId === category.id
                      ? "border-accent bg-accent-soft text-accent-ink"
                      : "border-border bg-surface-1 text-ink-secondary hover:border-border-strong",
                  )}
                >
                  {category.name}
                </button>
              ))}
            </div>
          ) : null}

          <Select
            className="mt-2"
            name="categoryId"
            value={categoryId}
            onChange={(event) => choose(event.target.value)}
            aria-label={t("category")}
          >
            <option value="">{t("noCategory")}</option>
            {relevant.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        </fieldset>

        <fieldset disabled={!canWrite} className="rounded-card border border-border p-3.5">
          <p className="text-xs text-ink-muted">{t("envelope")}</p>
          <GroupedPicker
            name="envelopeId"
            value={effectiveEnvelopeId || null}
            onChange={(id) => {
              setTouchedEnvelope(true);
              setEnvelopeId(id ?? "");
            }}
            options={envelopes}
            placeholder={t("noEnvelope")}
            className="mt-1.5"
            aria-label={t("envelope")}
          />
          {envelope ? (
            <p className="mt-1.5 text-xs text-ink-muted">
              {selected?.defaultEnvelopeId === envelope.id && !touchedEnvelope
                ? t("envelopeDefaultOf", { category: selected?.name ?? "" })
                : null}{" "}
              {t("availableAfter", {
                amount: formatMoney(
                  envelope.availableCents + (transaction.amount < 0 ? transaction.amount : 0),
                  transaction.currency,
                  locale,
                ),
              })}
            </p>
          ) : null}
        </fieldset>

        {suggestion && categoryId && canWrite ? (
          <div className="rounded-card bg-good-soft p-3.5">
            <Checkbox
              name="createRule"
              defaultChecked
              label={t("createRule")}
              description={t("createRuleDesc", {
                value: suggestion.value,
                count: suggestion.wouldMatch,
              })}
            />
          </div>
        ) : null}

        {state.status === "error" ? (
          <p className="text-sm font-medium text-critical" role="alert">
            {tCommon("error")}
          </p>
        ) : null}

        {inQueue ? <input type="hidden" name="next" value={nextId ?? "__done__"} /> : null}
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="lg" disabled={pending} className="flex-1">
              {pending ? tCommon("saving") : nextId ? t("saveAndNext") : tCommon("save")}
            </Button>
            {nextId ? (
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => router.push(`/transactions/${nextId}`)}
              >
                {t("skip")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </form>

      {canWrite ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <form action={ignoreTransactionAction}>
            <input type="hidden" name="transactionId" value={transaction.id} />
            <input type="hidden" name="ignored" value={transaction.ignored ? "false" : "true"} />
            <Button type="submit" variant="ghost" size="sm">
              {transaction.ignored ? t("unignore") : t("ignore")}
            </Button>
          </form>
          <ConfirmButton
            action={deleteTransactionAction}
            label={t("delete")}
            question={t("deleteQuestion")}
            confirmLabel={t("deleteConfirm")}
            cancelLabel={tCommon("cancel")}
          >
            <input type="hidden" name="transactionId" value={transaction.id} />
          </ConfirmButton>
        </div>
      ) : null}
    </Card>
  );
}
