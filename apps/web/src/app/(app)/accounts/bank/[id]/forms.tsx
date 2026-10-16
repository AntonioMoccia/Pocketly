"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { linkBankAccountAction, syncBankConnectionAction } from "@/app/actions/bank";
import { idleState } from "@/lib/action-state";
import { Button, Card, Select } from "@/components/ui";

/** Abbina un conto della banca a un conto principale, o ne crea uno nuovo. */
export function LinkAccountForm({
  connectionId,
  bankAccountId,
  current,
  options,
}: {
  connectionId: string;
  bankAccountId: string;
  current: string | null;
  options: { id: string; name: string }[];
}) {
  const t = useTranslations("bank");
  const tAll = useTranslations();
  const [state, action, pending] = useActionState(linkBankAccountAction, idleState);

  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="connectionId" value={connectionId} />
      <input type="hidden" name="bankAccountId" value={bankAccountId} />
      <Select name="target" defaultValue={current ?? ""} className="w-auto min-w-56 flex-1" aria-label={t("linkTo")}>
        <option value="">{t("doNotLink")}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
        <option value="__new__">{t("createAccount")}</option>
      </Select>
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {t("saveLink")}
      </Button>
      {state.status === "error" && state.messageKey ? (
        <p className="w-full text-sm font-medium text-critical" role="alert">
          {tAll(state.messageKey)}
        </p>
      ) : null}
    </form>
  );
}

/** "Aggiorna ora": legge subito saldi e movimenti, con l'utente presente. */
export function SyncNowForm({ connectionId }: { connectionId: string }) {
  const t = useTranslations("bank");
  const tAll = useTranslations();
  const [state, action, pending] = useActionState(syncBankConnectionAction, idleState);

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
      <div className="min-w-0">
        <p className="font-semibold text-ink">{t("syncTitle")}</p>
        <p className="text-sm text-ink-muted">
          {state.messageKey ? tAll(state.messageKey, state.messageValues) : t("syncDesc")}
        </p>
      </div>
      <form action={action}>
        <input type="hidden" name="connectionId" value={connectionId} />
        <Button type="submit" disabled={pending}>
          {pending ? t("syncing") : t("syncNow")}
        </Button>
      </form>
    </Card>
  );
}
