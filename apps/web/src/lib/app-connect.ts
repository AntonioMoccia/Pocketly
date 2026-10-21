/**
 * Richiesta di accesso dell'app mobile (`/connect`): regole condivise da
 * pagina, ritorno dopo il login e Server Action.
 *
 * Il rimando torna solo all'app: lo schema `pocketly://`, o quelli di Expo Go
 * durante lo sviluppo. Nessun indirizzo web, cosi la pagina non si presta a
 * mandare il codice altrove. Il codice da solo comunque non basta: serve il
 * segreto che resta nell'app (PKCE).
 */
export const CONNECT_COOKIE = "pocketly_app_connect";

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const APP_REDIRECT = /^(pocketly|exp|exps):\/\/[^\s]*$/i;

export type ConnectRequest = { challenge: string; redirect: string; device: string };

export function parseConnectRequest(params: {
  challenge?: string | null;
  redirect?: string | null;
  device?: string | null;
}): ConnectRequest | null {
  const challenge = params.challenge ?? "";
  const redirect = params.redirect ?? "";
  if (!CHALLENGE.test(challenge) || !APP_REDIRECT.test(redirect) || redirect.length > 500) {
    return null;
  }
  const device = (params.device ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80);
  return { challenge, redirect, device: device || "App" };
}

export function connectPath(request: ConnectRequest): string {
  const query = new URLSearchParams({
    challenge: request.challenge,
    redirect: request.redirect,
    device: request.device,
  });
  return `/connect?${query}`;
}

/** Aggiunge parametri al rimando verso l'app, rispettando quelli che ha gia. */
export function appRedirect(base: string, params: Record<string, string>): string {
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}${new URLSearchParams(params)}`;
}
