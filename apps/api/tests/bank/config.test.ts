import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bankConfig } from "@api/bank/config";

const PEM = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString()
  .trim();

describe("bankConfig", () => {
  it("senza application id o chiave la funzione e spenta", () => {
    expect(bankConfig({})).toBeNull();
    expect(bankConfig({ ENABLE_BANKING_APP_ID: "app" })).toBeNull();
    expect(bankConfig({ ENABLE_BANKING_PRIVATE_KEY: PEM })).toBeNull();
  });

  it("accetta il PEM nella variabile, anche con i \\n scritti a mano", () => {
    const config = bankConfig({
      ENABLE_BANKING_APP_ID: "app",
      ENABLE_BANKING_PRIVATE_KEY: PEM.replace(/\n/g, "\\n"),
      BETTER_AUTH_URL: "http://192.168.2.213:3000/",
    });
    expect(config).toEqual({
      appId: "app",
      privateKeyPem: PEM,
      redirectUrl: "http://192.168.2.213:3000/accounts/bank/callback",
    });
  });

  it("legge la chiave da un file e rispetta il redirect indicato", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "eb-"));
    const file = path.join(dir, "key.pem");
    writeFileSync(file, `${PEM}\n`);
    const config = bankConfig({
      ENABLE_BANKING_APP_ID: "app",
      ENABLE_BANKING_PRIVATE_KEY: file,
      ENABLE_BANKING_REDIRECT_URL: "https://pocketly.example/accounts/bank/callback",
    });
    expect(config?.privateKeyPem).toBe(PEM);
    expect(config?.redirectUrl).toBe("https://pocketly.example/accounts/bank/callback");
  });

  it("una chiave non valida spegne la funzione subito", () => {
    expect(
      bankConfig({
        ENABLE_BANKING_APP_ID: "app",
        ENABLE_BANKING_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
      }),
    ).toBeNull();
  });

  it("un file che non c'e spegne la funzione invece di far cadere l'API", () => {
    expect(
      bankConfig({ ENABLE_BANKING_APP_ID: "app", ENABLE_BANKING_PRIVATE_KEY: "/non/esiste.pem" }),
    ).toBeNull();
  });

  it("accetta il PEM tra virgolette, come in un .env", () => {
    const config = bankConfig({ ENABLE_BANKING_APP_ID: '"app"', ENABLE_BANKING_PRIVATE_KEY: `"${PEM}"` });
    expect(config?.appId).toBe("app");
    expect(config?.privateKeyPem).toBe(PEM);
  });

  it("accetta il PEM in base64", () => {
    const config = bankConfig({
      ENABLE_BANKING_APP_ID: "app",
      ENABLE_BANKING_PRIVATE_KEY: Buffer.from(PEM).toString("base64"),
    });
    expect(config?.privateKeyPem).toBe(PEM);
  });
});
