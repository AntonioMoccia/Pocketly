"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { linkBankPocketsAction } from "@/app/actions/bank";
import { idleState } from "@/lib/action-state";
import { Badge, Button, Select } from "@/components/ui";

export type BankPocketRow = {
  bankAccountId: string;
  name: string;
  /** Proposta: un Pocket esistente, "__new__" per crearlo, "" per lasciarlo. */
  suggested: string;
  /** Gia abbinato a questo Pocket di Pocketly. */
  linkedTo: string | null;
};

/**
 * I Pocket della banca (Revolut li espone come conti) accanto ai Pocket del
 * conto: per ognuno l'abbinamento proposto, e un salvataggio solo.
 */
export function BankPocketsForm({
  mainAccountId,
  currency,
  rows,
  pockets,
}: {
  mainAccountId: string;
  currency: string;
  rows: BankPocketRow[];
  pockets: { id: string; name: string }[];
}) {
  const t = useTranslations("bank");
  const tAll = useTranslations();
  const [state, action, pending] = useActionState(linkBankPocketsAction, idleState);
  const pending_ = rows.filter((row) => !row.linkedTo).length;

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="mainAccountId" value={mainAccountId} />
      <input type="hidden" name="currency" value={currency} />

      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.bankAccountId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span className="min-w-0 truncate font-medium text-ink">{row.name}</span>
            <input type="hidden" name={`name:${row.bankAccountId}`} value={row.name} />
            {row.linkedTo ? (
              <Badge tone="good">→ {pockets.find((pocket) => pocket.id === row.linkedTo)?.name ?? t("linked")}</Badge>
            ) : (
              <Select
                name={`pocket:${row.bankAccountId}`}
                defaultValue={row.suggested}
                className="h-10 w-auto min-w-48 text-sm"
                aria-label={t("pocketFor", { name: row.name })}
              >
                <option value="__new__">{t("createAsPocket", { name: row.name })}</option>
                {pockets.map((pocket) => (
                  <option key={pocket.id} value={pocket.id}>
                    → {pocket.name}
                  </option>
                ))}
                <option value="">{t("doNotLink")}</option>
              </Select>
            )}
          </li>
        ))}
      </ul>

      {state.status === "error" && state.messageKey ? (
        <p className="text-sm font-medium text-critical" role="alert">
          {tAll(state.messageKey)}
        </p>
      ) : null}
      {state.status === "success" && state.messageKey ? (
        <p className="text-sm font-medium text-good" role="status">
          {tAll(state.messageKey, state.messageValues)}
        </p>
      ) : null}

      {pending_ > 0 ? (
        <Button type="submit" disabled={pending}>
          {pending ? t("linking") : t("linkPockets", { count: pending_ })}
        </Button>
      ) : null}
    </form>
  );
}
