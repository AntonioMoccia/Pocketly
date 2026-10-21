/**
 * Password e secondo fattore per i client che usano il token (l'app): le
 * stesse operazioni che il sito fa su `/api/auth/*`, raggiunte da
 * `/api/v1/me/security`.
 *
 * Passano dall'handler di Better Auth, non dalle sue funzioni interne, come il
 * login in `token.controller.ts`: cosi valgono anche qui i limiti ai
 * tentativi, che difendono la password da chi prova a indovinarla.
 *
 * Cambio password, conferma e disattivazione del secondo fattore chiudono la
 * sessione corrente e ne aprono una nuova: il nuovo token torna al client,
 * che lo sostituisce al vecchio e resta dentro.
 */
import { eq } from "drizzle-orm";
import { DomainError } from "@pocketly/domain/errors";
import { db } from "@api/db";
import { users } from "@api/db/schema";
import { auth, CLIENT_IP_HEADER } from "@api/auth/auth";
import { env } from "@api/lib/env";

/** Chi chiama: le credenziali della richiesta e l'indirizzo calcolato dall'API. */
export type SecurityClient = {
  authorization?: string;
  cookie?: string;
  ipAddress: string;
  userAgent?: string;
};

async function callAuth(client: SecurityClient, path: string, body: unknown) {
  const headers = new Headers({
    "content-type": "application/json",
    [CLIENT_IP_HEADER]: client.ipAddress,
    // Con un cookie Better Auth vuole un'origine fidata: quella del sito,
    // perche la chiamata parte dall'API stessa.
    origin: env().BETTER_AUTH_URL,
  });
  if (client.authorization) headers.set("authorization", client.authorization);
  if (client.cookie) headers.set("cookie", client.cookie);
  if (client.userAgent) headers.set("user-agent", client.userAgent);

  const response = await auth.handler(
    new Request(`${env().BETTER_AUTH_URL}/api/auth${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
  if (response.status === 429) throw new DomainError("tooManyAttempts");
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  // Il plugin bearer consegna qui il token della sessione nuova, se c'e.
  return { ok: response.ok, data, token: response.headers.get("set-auth-token") };
}

export async function securityStatus(userId: string): Promise<{ twoFactorEnabled: boolean }> {
  const [row] = await db
    .select({ twoFactorEnabled: users.twoFactorEnabled })
    .from(users)
    .where(eq(users.id, userId));
  return { twoFactorEnabled: row?.twoFactorEnabled ?? false };
}

/** Come sul sito: la nuova password chiude tutte le altre sessioni. */
export async function changePassword(
  client: SecurityClient,
  input: { currentPassword: string; newPassword: string },
): Promise<{ token: string | null }> {
  const result = await callAuth(client, "/change-password", { ...input, revokeOtherSessions: true });
  if (!result.ok) throw new DomainError("invalidCredentials");
  return { token: result.token };
}

/** Primo passo: segreto (URI `otpauth://`) e codici di recupero. */
export async function enableTwoFactor(
  client: SecurityClient,
  password: string,
): Promise<{ totpURI: string; backupCodes: string[] }> {
  const result = await callAuth(client, "/two-factor/enable", { password });
  if (!result.ok || typeof result.data?.totpURI !== "string") {
    throw new DomainError("invalidCredentials");
  }
  return {
    totpURI: result.data.totpURI,
    backupCodes: Array.isArray(result.data.backupCodes) ? result.data.backupCodes.map(String) : [],
  };
}

/** Secondo passo: il primo codice dell'app di autenticazione attiva il secondo fattore. */
export async function verifyTwoFactor(
  client: SecurityClient,
  code: string,
): Promise<{ token: string | null }> {
  const result = await callAuth(client, "/two-factor/verify-totp", { code });
  if (!result.ok) throw new DomainError("invalidTwoFactorCode");
  return { token: result.token };
}

export async function disableTwoFactor(
  client: SecurityClient,
  password: string,
): Promise<{ token: string | null }> {
  const result = await callAuth(client, "/two-factor/disable", { password });
  if (!result.ok) throw new DomainError("invalidCredentials");
  return { token: result.token };
}
