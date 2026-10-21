"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import {
  changePasswordAction,
  confirmTotpAction,
  disableTotpAction,
  enableTotpAction,
} from "@/app/actions/auth";
import { idleState, type ActionState } from "@/lib/action-state";
import { Button, Field, Input } from "@/components/ui";
import { AddPasskeyButton } from "@/components/passkey-button";

type TotpState = ActionState & { totpUri?: string; backupCodes?: string[] };

/**
 * Password e secondo fattore. Il QR si costruisce da un URI `otpauth://`:
 * si mostra come link, senza caricare una libreria di QR, e l'utente puo
 * anche incollare il segreto a mano nell'app di autenticazione. Il secondo
 * fattore vale solo dopo il primo codice giusto; attivo, si disattiva con la
 * password. L'app fa lo stesso percorso (`/me/security`).
 */
export function SecurityForm({ twoFactorEnabled }: { twoFactorEnabled: boolean }) {
  const t = useTranslations("settings");
  const tAll = useTranslations();
  const tAuth = useTranslations("auth");
  const tCommon = useTranslations("common");

  const [passwordState, passwordAction, passwordPending] = useActionState(
    changePasswordAction,
    idleState,
  );

  return (
    <div className="space-y-6">
      <form action={passwordAction} className="space-y-3">
        <h3 className="font-semibold text-ink">{t("changePassword")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("currentPassword")} htmlFor="current-password">
            <Input
              id="current-password"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
          </Field>
          <Field label={t("newPassword")} htmlFor="new-password" hint={tAuth("passwordHint")}>
            <Input
              id="new-password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
          </Field>
        </div>

        {passwordState.status === "error" ? (
          <p className="text-sm font-medium text-critical" role="alert">
            {passwordState.messageKey === "auth.tooManyAttempts"
              ? tAll("auth.tooManyAttempts")
              : tAuth("invalidCredentials")}
          </p>
        ) : null}
        {passwordState.status === "success" ? (
          <p className="text-sm font-medium text-good" role="status">
            {t("passwordChanged")}
          </p>
        ) : null}

        <Button type="submit" disabled={passwordPending}>
          {passwordPending ? tCommon("saving") : tCommon("save")}
        </Button>
      </form>

      <div className="border-t border-border pt-5">
        <h3 className="font-semibold text-ink">{tAuth("passkeys")}</h3>
        <p className="mt-1 text-sm text-ink-secondary">{tAuth("passkeysDesc")}</p>
        <div className="mt-3">
          <AddPasskeyButton />
        </div>
      </div>

      <div className="border-t border-border pt-5">
        {twoFactorEnabled ? <DisableTotp /> : <EnableTotp />}
      </div>
    </div>
  );
}

/** Messaggio di un'azione: la chiave arriva intera ("auth.twoFactorInvalid"). */
function ActionMessage({ state }: { state: ActionState }) {
  const tAll = useTranslations();
  const tCommon = useTranslations("common");
  if (state.status === "idle") return null;
  const text = state.messageKey ? tAll(state.messageKey) : tCommon("error");
  return state.status === "error" ? (
    <p className="text-sm font-medium text-critical" role="alert">
      {text}
    </p>
  ) : (
    <p className="text-sm font-medium text-good" role="status">
      {text}
    </p>
  );
}

function EnableTotp() {
  const tAuth = useTranslations("auth");
  const tCommon = useTranslations("common");
  const [totpState, totpAction, totpPending] = useActionState<TotpState, FormData>(
    enableTotpAction,
    idleState,
  );
  const [confirmState, confirmAction, confirmPending] = useActionState(
    confirmTotpAction,
    idleState,
  );
  const [showTotp, setShowTotp] = useState(false);

  const secret = totpState.totpUri
    ? new URL(totpState.totpUri.replace("otpauth://", "https://")).searchParams.get("secret")
    : null;

  return (
    <>
      <h3 className="font-semibold text-ink">{tAuth("twoFactorEnable")}</h3>
      <p className="mt-1 text-sm text-ink-secondary">{tAuth("twoFactorScan")}</p>

      {!showTotp ? (
        <Button variant="outline" className="mt-3" onClick={() => setShowTotp(true)}>
          {tAuth("twoFactorEnable")}
        </Button>
      ) : totpState.totpUri ? null : (
        <form action={totpAction} className="mt-3 space-y-3">
          <Field label={tAuth("password")} htmlFor="totp-password">
            <Input
              id="totp-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="max-w-xs"
            />
          </Field>

          {totpState.status === "error" ? <ActionMessage state={totpState} /> : null}

          <Button type="submit" disabled={totpPending}>
            {totpPending ? tCommon("saving") : tCommon("confirm")}
          </Button>
        </form>
      )}

      {totpState.totpUri ? (
        <div className="mt-4 space-y-3 rounded-card bg-surface-2 p-4">
          <div>
            <p className="text-sm font-semibold text-ink">{tAuth("twoFactorSecret")}</p>
            <p className="mt-1 break-all font-mono text-sm text-ink">{secret}</p>
            <a
              href={totpState.totpUri}
              className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
            >
              {tAuth("twoFactorOpenApp")}
            </a>
          </div>

          {totpState.backupCodes && totpState.backupCodes.length > 0 ? (
            <div>
              <p className="text-sm font-semibold text-ink">{tAuth("twoFactorBackupCodes")}</p>
              <ul className="mt-1 grid grid-cols-2 gap-1 font-mono text-sm text-ink">
                {totpState.backupCodes.map((code) => (
                  <li key={code}>{code}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <form action={confirmAction} className="space-y-3">
            <p className="text-sm text-ink-secondary">{tAuth("twoFactorConfirmHint")}</p>
            <Field
              label={tAuth("twoFactorCode")}
              htmlFor="totp-code"
              hint={tAuth("twoFactorHint")}
            >
              <Input
                id="totp-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                className="max-w-xs bg-surface-1"
              />
            </Field>
            <ActionMessage state={confirmState} />
            <Button type="submit" disabled={confirmPending}>
              {confirmPending ? tCommon("saving") : tCommon("confirm")}
            </Button>
          </form>
        </div>
      ) : null}
    </>
  );
}

function DisableTotp() {
  const tAuth = useTranslations("auth");
  const tCommon = useTranslations("common");
  const [state, action, pending] = useActionState(disableTotpAction, idleState);

  return (
    <>
      <h3 className="font-semibold text-ink">{tAuth("twoFactorTitle")}</h3>
      <p className="mt-1 text-sm font-medium text-good">{tAuth("twoFactorActive")}</p>
      <form action={action} className="mt-3 space-y-3">
        <Field label={tAuth("password")} htmlFor="totp-disable-password">
          <Input
            id="totp-disable-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="max-w-xs"
          />
        </Field>
        <ActionMessage state={state} />
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? tCommon("saving") : tAuth("twoFactorDisable")}
        </Button>
      </form>
    </>
  );
}
