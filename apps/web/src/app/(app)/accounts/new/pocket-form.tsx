"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { createPocketAction } from "@/app/actions/accounts";
import { idleState } from "@/lib/action-state";
import { AmountInput, Button, Card, Field, Input, Select, cn } from "@/components/ui";

type EnvelopeOption = { id: string; name: string; mainAccountName: string };

/**
 * Nuovo Pocket: nome, dove stanno i soldi, cosa fare degli avanzi. Il resto
 * (tipo, categoria, valuta, liquidita) lo eredita dal conto che lo contiene.
 */
export function PocketForm({
  parent,
  envelopes,
}: {
  parent: { id: string; name: string; currency: string; linked: boolean };
  envelopes: EnvelopeOption[];
}) {
  const t = useTranslations("accounts");
  const tCommon = useTranslations("common");
  const [state, action, pending] = useActionState(createPocketAction, idleState);
  const [where, setWhere] = useState<"bank" | "app">("app");
  const [leftover, setLeftover] = useState<"accumulate" | "sweep">("accumulate");

  const option = (
    group: string,
    value: string,
    current: string,
    onPick: () => void,
    title: string,
    description: string,
  ) => (
    <label
      className={cn(
        "flex cursor-pointer gap-3 rounded-card p-3.5 transition-colors",
        current === value ? "border-2 border-accent bg-surface-3" : "border border-border bg-surface-1 hover:border-border-strong",
      )}
    >
      <input
        type="radio"
        name={group}
        value={value}
        checked={current === value}
        onChange={onPick}
        className="mt-1 size-5 shrink-0 accent-[var(--color-accent)]"
      />
      <span>
        <span className="block font-bold text-ink">{title}</span>
        <span className="text-sm text-ink-secondary">{description}</span>
      </span>
    </label>
  );

  const errorText =
    state.status !== "error"
      ? null
      : state.messageKey === "accounts.sweepTargetRequired"
        ? t("sweepTargetRequired")
        : state.messageKey === "balances.invalidAmount"
          ? t("pocketInvalidBalance")
          : tCommon("error");

  return (
    <Card className="p-5">
      <form action={action} className="space-y-5">
        <input type="hidden" name="parentId" value={parent.id} />

        <Field label={t("pocketName")} htmlFor="name">
          <Input id="name" name="name" required maxLength={60} placeholder={t("pocketNamePlaceholder")} autoFocus />
        </Field>

        <fieldset className="space-y-2.5">
          <legend className="mb-2.5 text-sm font-medium text-ink-secondary">{t("pocketWhere")}</legend>
          {option("where", "bank", where, () => setWhere("bank"), t("pocketInBank"), t("pocketInBankDesc", { account: parent.name }))}
          {option("where", "app", where, () => setWhere("app"), t("pocketInApp"), t("pocketInAppDesc", { account: parent.name }))}
          {where === "bank" ? (
            parent.linked ? (
              <p className="rounded-card bg-surface-2 p-3 text-sm text-ink-secondary">{t("pocketBankLinked")}</p>
            ) : (
              <Field label={t("pocketBalance")} htmlFor="initialBalance" hint={t("pocketBalanceHint")}>
                <AmountInput id="initialBalance" name="initialBalance" placeholder={`0,00 ${parent.currency}`} />
              </Field>
            )
          ) : (
            <p className="rounded-card bg-surface-2 p-3 text-sm text-ink-secondary">{t("pocketInAppStart")}</p>
          )}
        </fieldset>

        <fieldset className="space-y-2.5">
          <legend className="mb-2.5 text-sm font-medium text-ink-secondary">{t("pocketLeftover")}</legend>
          {option("leftoverPolicy", "accumulate", leftover, () => setLeftover("accumulate"), t("pocketAccumulate"), t("pocketAccumulateDesc"))}
          {option("leftoverPolicy", "sweep", leftover, () => setLeftover("sweep"), t("pocketSweep"), t("pocketSweepDesc"))}
          {leftover === "sweep" ? (
            <Field label={t("pocketSweepTo")} htmlFor="sweepToEnvelopeId">
              <Select id="sweepToEnvelopeId" name="sweepToEnvelopeId" required defaultValue="">
                <option value="" disabled>
                  {t("pocketSweepChoose")}
                </option>
                {[...new Set(envelopes.map((envelope) => envelope.mainAccountName))].map((group) => (
                  <optgroup key={group} label={group}>
                    {envelopes
                      .filter((envelope) => envelope.mainAccountName === group)
                      .map((envelope) => (
                        <option key={envelope.id} value={envelope.id}>
                          {envelope.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
          ) : null}
        </fieldset>

        {errorText ? (
          <p className="text-sm font-medium text-critical" role="alert">
            {errorText}
          </p>
        ) : null}

        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? tCommon("saving") : t("pocketCreate")}
        </Button>
      </form>
    </Card>
  );
}
