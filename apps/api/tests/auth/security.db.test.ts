import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { auth } from "@api/auth/auth";
import {
  changePassword,
  disableTwoFactor,
  enableTwoFactor,
  securityStatus,
  verifyTwoFactor,
} from "@api/data/security";

const PASSWORD = "password-iniziale-1";

/** Utente vero, con password, e il token della sua sessione come lo usa l'app. */
async function signUp() {
  const label = crypto.randomUUID().slice(0, 8);
  const { headers, response } = await auth.api.signUpEmail({
    body: { name: "Test", email: `${label}@example.test`, password: PASSWORD },
    returnHeaders: true,
  });
  const token = headers.get("set-auth-token");
  if (!token) throw new Error("token mancante");
  return { userId: response.user.id, email: `${label}@example.test`, token };
}

const client = (token: string) => ({
  authorization: `Bearer ${token}`,
  ipAddress: "10.0.0.3",
  userAgent: "Pocketly iOS",
});

async function userOf(token: string) {
  const session = await auth.api.getSession({
    headers: new Headers({ authorization: `Bearer ${token}` }),
  });
  return session?.user.id ?? null;
}

/** Codice TOTP (RFC 6238) dal segreto base32 dell'URI, come l'app di autenticazione. */
function totpFrom(uri: string): string {
  const secret = new URL(uri.replace("otpauth://", "https://")).searchParams.get("secret") ?? "";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }
  const key = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const value = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, "0");
}

describe("sicurezza dell'account dall'app", () => {
  it("con la password attuale sbagliata non cambia nulla", async () => {
    const user = await signUp();
    await expect(
      changePassword(client(user.token), { currentPassword: "sbagliata-123", newPassword: "nuova-password-1" }),
    ).rejects.toMatchObject({ code: "invalidCredentials" });
    expect(await userOf(user.token)).toBe(user.userId);
  });

  it("cambiare password chiude le altre sessioni e da all'app un token nuovo", async () => {
    const user = await signUp();
    const other = await auth.api.signInEmail({
      body: { email: user.email, password: PASSWORD },
      returnHeaders: true,
    });
    const otherToken = other.headers.get("set-auth-token")!;

    const { token } = await changePassword(client(user.token), {
      currentPassword: PASSWORD,
      newPassword: "nuova-password-1",
    });

    expect(token).toBeTruthy();
    expect(await userOf(token!)).toBe(user.userId);
    expect(await userOf(user.token)).toBeNull();
    expect(await userOf(otherToken)).toBeNull();
    await expect(
      auth.api.signInEmail({ body: { email: user.email, password: "nuova-password-1" } }),
    ).resolves.toBeTruthy();
  });

  it("il secondo fattore si attiva solo dopo il primo codice giusto, e si disattiva con la password", async () => {
    const user = await signUp();
    expect(await securityStatus(user.userId)).toEqual({ twoFactorEnabled: false });

    await expect(enableTwoFactor(client(user.token), "sbagliata-123")).rejects.toMatchObject({
      code: "invalidCredentials",
    });

    const setup = await enableTwoFactor(client(user.token), PASSWORD);
    expect(setup.totpURI).toMatch(/^otpauth:\/\/totp\//);
    expect(setup.backupCodes.length).toBeGreaterThan(0);
    expect(await securityStatus(user.userId)).toEqual({ twoFactorEnabled: false });

    await expect(verifyTwoFactor(client(user.token), "000000")).rejects.toMatchObject({
      code: "invalidTwoFactorCode",
    });

    const verified = await verifyTwoFactor(client(user.token), totpFrom(setup.totpURI));
    expect(await securityStatus(user.userId)).toEqual({ twoFactorEnabled: true });
    // La sessione ruota: il vecchio token non vale piu, quello nuovo si.
    expect(verified.token).toBeTruthy();
    expect(await userOf(verified.token!)).toBe(user.userId);
    expect(await userOf(user.token)).toBeNull();

    await expect(disableTwoFactor(client(verified.token!), "sbagliata-123")).rejects.toMatchObject({
      code: "invalidCredentials",
    });
    const disabled = await disableTwoFactor(client(verified.token!), PASSWORD);
    expect(await securityStatus(user.userId)).toEqual({ twoFactorEnabled: false });
    expect(await userOf(disabled.token ?? verified.token!)).toBe(user.userId);
  });
});
