/**
 * Configurazione di Enable Banking. Nel self-hosted ognuno usa la propria
 * applicazione: senza application id e chiave la funzione resta spenta e il
 * resto dell'app lavora come prima.
 *
 *   ENABLE_BANKING_APP_ID         id dell'applicazione (Control Panel)
 *   ENABLE_BANKING_PRIVATE_KEY    chiave PEM, nella variabile o come percorso
 *   ENABLE_BANKING_REDIRECT_URL   facoltativo; default <BETTER_AUTH_URL>/accounts/bank/callback
 */
import { createPrivateKey } from "node:crypto";
import { readFileSync } from "node:fs";

export type BankConfig = { appId: string; privateKeyPem: string; redirectUrl: string };

type Source = Record<string, string | undefined>;

export function bankConfig(source: Source = process.env): BankConfig | null {
  const appId = source.ENABLE_BANKING_APP_ID?.trim();
  const rawKey = source.ENABLE_BANKING_PRIVATE_KEY?.trim();
  if (!appId || !rawKey) return null;

  let privateKeyPem: string;
  if (rawKey.startsWith("-----BEGIN")) {
    // In un .env la chiave sta su una riga sola, con i ritorni a capo scritti.
    privateKeyPem = rawKey.replace(/\\n/g, "\n");
  } else {
    try {
      privateKeyPem = readFileSync(rawKey, "utf8").trim();
    } catch {
      console.warn("[bank] ENABLE_BANKING_PRIVATE_KEY: file non leggibile, collegamento spento.");
      return null;
    }
  }

  // Una chiave illeggibile si scopre qui, non alla prima richiesta alla banca.
  try {
    createPrivateKey(privateKeyPem);
  } catch {
    console.warn("[bank] ENABLE_BANKING_PRIVATE_KEY non e una chiave privata valida: collegamento spento.");
    return null;
  }

  const base = (source.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const redirectUrl =
    source.ENABLE_BANKING_REDIRECT_URL?.trim() || `${base}/accounts/bank/callback`;

  return { appId, privateKeyPem, redirectUrl };
}
