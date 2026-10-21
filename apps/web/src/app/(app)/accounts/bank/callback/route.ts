/**
 * Ritorno dalla banca dopo il consenso (redirect URL registrato su Enable
 * Banking). Scambia il codice con la sessione tramite l'API e porta
 * l'utente ad abbinare i conti trovati.
 *
 * Il codice e lo state non finiscono mai nei log: si passano all'API e
 * basta. Il redirect e relativo, cosi funziona da qualunque indirizzo.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { bankStateAppRedirect } from "@pocketly/domain/bank";
import { api, ApiError } from "@/lib/api";
import { appRedirect } from "@/lib/app-connect";

const RETURN_COOKIE = "pocketly_bank_return";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  const state = params.get("state");

  // Partito dall'app: si gira tutto all'app, che completa col suo token.
  const appTarget = state ? bankStateAppRedirect(state) : null;
  if (appTarget) {
    redirect(
      appRedirect(appTarget, params.get("error") || !code ? { error: "denied" } : { code, state: state! }),
    );
  }

  if (params.get("error") || !code || !state) {
    redirect("/accounts/bank/new?error=denied");
  }

  // Se il collegamento e partito da un conto, si torna li a scegliere.
  const store = await cookies();
  const returnAccountId = store.get(RETURN_COOKIE)?.value;
  store.delete(RETURN_COOKIE);
  const fromAccount = returnAccountId && UUID.test(returnAccountId) ? returnAccountId : null;

  let target: string;
  try {
    const { connectionId } = await api.post<{ connectionId: string }>("/bank/callback", {
      code,
      state,
    });
    target = fromAccount
      ? `/accounts/${fromAccount}?bank=${connectionId}`
      : `/accounts/bank/${connectionId}?linked=1`;
  } catch (error) {
    const reason = error instanceof ApiError ? error.code : "serverError";
    target = `/accounts/bank/new?error=${encodeURIComponent(reason)}`;
  }
  redirect(target);
}
