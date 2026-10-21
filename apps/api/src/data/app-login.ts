/**
 * Accesso dell'app dal sito, come Nextcloud: l'app apre la pagina del sito,
 * l'utente entra li (password, secondo fattore o passkey) e concede
 * l'accesso. Il sito rimanda all'app un codice monouso; l'app lo scambia con
 * il token della sua sessione.
 *
 * Il codice da solo non basta (PKCE): l'app manda al sito solo l'impronta
 * SHA-256 di un segreto che tiene per se, e allo scambio mostra il segreto.
 * Chi intercetta il codice nel rimando all'app non puo usarlo.
 *
 * Il codice vive cinque minuti nella tabella delle verifiche di Better Auth,
 * salvato come hash, e si consuma al primo tentativo, giusto o sbagliato.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { DomainError } from "@pocketly/domain/errors";
import { db } from "@api/db";
import { verifications } from "@api/db/schema";
import { auth } from "@api/auth/auth";
import { env } from "@api/lib/env";
import { hashToken } from "@api/lib/crypto";

const CODE_TTL_MS = 5 * 60 * 1000;
const PREFIX = "app-login:";
/** Impronta SHA-256 in base64url, senza riempimento: 43 caratteri. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

type Pending = { userId: string; challenge: string; deviceName: string };

export async function authorizeApp(
  userId: string,
  input: { challenge: string; deviceName: string },
): Promise<{ code: string }> {
  if (!CHALLENGE.test(input.challenge)) throw new DomainError("appChallengeInvalid");
  const code = randomBytes(32).toString("base64url");
  const value: Pending = {
    userId,
    challenge: input.challenge,
    deviceName: input.deviceName.trim().slice(0, 80) || "App",
  };
  await db.insert(verifications).values({
    id: crypto.randomUUID(),
    identifier: `${PREFIX}${hashToken(code)}`,
    value: JSON.stringify(value),
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  return { code };
}

export async function exchangeAppCode(
  input: { code: string; verifier: string },
  client: { userAgent: string; ipAddress: string },
): Promise<{ token: string }> {
  // Lettura e consumo in un'unica istruzione: due scambi simultanei con lo
  // stesso codice non passano entrambi, e un segreto sbagliato lo brucia.
  const [row] = await db
    .delete(verifications)
    .where(
      and(
        eq(verifications.identifier, `${PREFIX}${hashToken(input.code)}`),
        gt(verifications.expiresAt, new Date()),
      ),
    )
    .returning({ value: verifications.value });
  if (!row) throw new DomainError("appCodeInvalid");

  const pending = JSON.parse(row.value) as Pending;
  const expected = Buffer.from(pending.challenge);
  const actual = Buffer.from(createHash("sha256").update(input.verifier).digest("base64url"));
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new DomainError("appCodeInvalid");
  }

  const context = await auth.$context;
  const session = await context.internalAdapter.createSession(pending.userId, false, {
    userAgent: client.userAgent.slice(0, 300) || pending.deviceName,
    ipAddress: client.ipAddress,
  });
  if (!session) throw new DomainError("appCodeInvalid");
  return { token: signSessionToken(session.token) };
}

/**
 * Il plugin bearer accetta solo token firmati (`requireSignature`): la firma
 * e la stessa del cookie di sessione, HMAC-SHA256 con il segreto dell'app.
 */
function signSessionToken(token: string): string {
  const signature = createHmac("sha256", env().BETTER_AUTH_SECRET)
    .update(token)
    .digest("base64");
  return `${token}.${signature}`;
}
