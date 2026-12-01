"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { attachBankAccountAction } from "@/app/actions/bank";
import { idleState } from "@/lib/action-state";
import { Button, Select } from "@/components/ui";

/** Sceglie quale conto bancario gia autorizzato aggiorna questo conto. */
export function AttachBankForm({
  accountId,
  options,
  suggestedId,
}: {
  accountId: string;
  options: { id: string; label: string }[];
  /** Solo un abbinamento evidente arriva gia scelto. */
  suggestedId: string | null;
}) {
  const t = useTranslations("bank");
  const tAll = useTranslations();
  const [state, action, pending] = useActionState(attachBankAccountAction, idleState);

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="accountId" value={accountId} />
      <Select
        name="bankAccountId"
        required
        defaultValue={suggestedId ?? ""}
        className="w-auto min-w-56 flex-1"
        aria-label={t("linkTo")}
      >
        <option value="" disabled>
          {t("pickBankAccount")}
        </option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </Select>
      <Button type="submit" size="sm" disabled={pending}>
        {t("attach")}
      </Button>
      {state.status === "error" && state.messageKey ? (
        <p className="w-full text-sm font-medium text-critical" role="alert">
          {tAll(state.messageKey)}
        </p>
      ) : null}
    </form>
  );
}
