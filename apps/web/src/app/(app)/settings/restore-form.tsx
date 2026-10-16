"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { restoreBackupAction } from "@/app/actions/misc";
import { idleState } from "@/lib/action-state";
import { Button, Checkbox, Field, Input } from "@/components/ui";

/**
 * Ripristino da un backup JSON. Sostituisce tutto: la spunta di conferma e
 * obbligatoria, e il messaggio dice cosa e stato caricato.
 */
export function RestoreForm() {
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const [state, action, pending] = useActionState(restoreBackupAction, idleState);

  return (
    <form action={action} className="space-y-3 rounded-card border border-critical/40 p-4">
      <div>
        <h3 className="font-semibold text-ink">{t("restore")}</h3>
        <p className="mt-1 text-sm text-ink-secondary">{t("restoreDesc")}</p>
      </div>

      <Field label={t("restoreFile")} htmlFor="restore-file">
        <Input id="restore-file" name="file" type="file" accept="application/json,.json" required />
      </Field>

      <Checkbox name="confirm" label={t("restoreConfirm")} />

      {state.status === "error" ? (
        <p className="text-sm font-medium text-critical" role="alert">
          {state.messageKey?.startsWith("settings.") ? t(state.messageKey.slice(9)) : tCommon("error")}
        </p>
      ) : null}
      {state.status === "success" ? (
        <p className="text-sm font-medium text-good" role="status">
          {t("restoreDone", state.messageValues)}
        </p>
      ) : null}

      <Button type="submit" variant="danger" disabled={pending}>
        {pending ? t("restoring") : t("restoreButton")}
      </Button>
    </form>
  );
}
