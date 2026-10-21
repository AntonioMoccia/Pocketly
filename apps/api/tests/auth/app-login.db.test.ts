import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { auth } from "@api/auth/auth";
import { authorizeApp, exchangeAppCode } from "@api/data/app-login";
import { seedHousehold } from "../support/fixtures";

/** Coppia PKCE come la crea l'app: segreto casuale e la sua impronta. */
function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

const client = { userAgent: "Pocketly iOS", ipAddress: "10.0.0.2" };

describe("accesso dell'app dal sito", () => {
  it("il codice e il segreto giusti danno un token che apre la sessione dell'utente", async () => {
    const seed = await seedHousehold();
    const { verifier, challenge } = pkce();
    const { code } = await authorizeApp(seed.userId, { challenge, deviceName: "iPhone" });

    const { token } = await exchangeAppCode({ code, verifier }, client);
    const session = await auth.api.getSession({
      headers: new Headers({ authorization: `Bearer ${token}` }),
    });
    expect(session?.user.id).toBe(seed.userId);
    expect(session?.session.userAgent).toBe("Pocketly iOS");
  });

  it("senza il segreto il codice non vale: chi lo intercetta non entra", async () => {
    const seed = await seedHousehold();
    const { challenge } = pkce();
    const { code } = await authorizeApp(seed.userId, { challenge, deviceName: "iPhone" });

    await expect(
      exchangeAppCode({ code, verifier: pkce().verifier }, client),
    ).rejects.toMatchObject({ code: "appCodeInvalid" });
  });

  it("il codice si usa una volta sola", async () => {
    const seed = await seedHousehold();
    const { verifier, challenge } = pkce();
    const { code } = await authorizeApp(seed.userId, { challenge, deviceName: "iPhone" });

    await exchangeAppCode({ code, verifier }, client);
    await expect(exchangeAppCode({ code, verifier }, client)).rejects.toMatchObject({
      code: "appCodeInvalid",
    });
  });

  it("un tentativo con il segreto sbagliato brucia il codice", async () => {
    const seed = await seedHousehold();
    const { verifier, challenge } = pkce();
    const { code } = await authorizeApp(seed.userId, { challenge, deviceName: "iPhone" });

    await expect(
      exchangeAppCode({ code, verifier: pkce().verifier }, client),
    ).rejects.toMatchObject({ code: "appCodeInvalid" });
    await expect(exchangeAppCode({ code, verifier }, client)).rejects.toMatchObject({
      code: "appCodeInvalid",
    });
  });

  it("un codice inventato non vale", async () => {
    await expect(
      exchangeAppCode(
        { code: randomBytes(32).toString("base64url"), verifier: pkce().verifier },
        client,
      ),
    ).rejects.toMatchObject({ code: "appCodeInvalid" });
  });
});
