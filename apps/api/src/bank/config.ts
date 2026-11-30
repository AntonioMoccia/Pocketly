/**
 * Configurazione di Enable Banking. Nel self-hosted ognuno usa la propria
 * applicazione: senza application id e chiave la funzione resta spenta e il
 * resto dell'app lavora come prima.
 *
 *   ENABLE_BANKING_APP_ID         id dell'applicazione (Control Panel)
 *   ENABLE_BANKING_PRIVATE_KEY    chiave PEM: il testo del file (su Vercel), il
 *                                 percorso del file (Docker) o il PEM in base64
 *   ENABLE_BANKING_REDIRECT_URL   facoltativo; default <BETTER_AUTH_URL>/accounts/bank/callback
 */
import { createPrivateKey } from "node:crypto";
import { readFileSync } from "node:fs";

export type BankConfig = { appId: string; privateKeyPem: string; redirectUrl: string };

type Source = Record<string, string | undefined>;

export function bankConfig(source: Source = process.env): BankConfig | null {
  const appId = unquote(source.ENABLE_BANKING_APP_ID);
  const rawKey = unquote(source.ENABLE_BANKING_PRIVATE_KEY);
  if (!appId || !rawKey) return null;

  const privateKeyPem = readKey(rawKey);
  if (!privateKeyPem) return null;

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

/** Toglie spazi e le virgolette che restano copiando da un file .env. */
function unquote(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  const quoted = /^(["'])([\s\S]*)\1$/.exec(trimmed);
  return (quoted ? quoted[2]! : trimmed).trim();
}

/**
 * La chiave arriva in tre forme: il testo PEM (una riga con i \n scritti, o
 * su piu righe), il percorso di un file, o il PEM in base64 per gli ambienti
 * che non accettano piu righe. Il contenuto non finisce mai nei log.
 */
function readKey(raw: string): string | null {
  if (raw.startsWith("-----BEGIN")) return raw.replace(/\\n/g, "\n");

  try {
    return readFileSync(raw, "utf8").trim();
  } catch {
    // Non e un file: forse e il PEM in base64.
  }

  if (/^[A-Za-z0-9+/=\s]+$/.test(raw)) {
    const decoded = Buffer.from(raw.replace(/\s+/g, ""), "base64").toString("utf8").trim();
    if (decoded.startsWith("-----BEGIN")) return decoded;
  }

  const looksLikePath = raw.startsWith("/") || raw.startsWith("~") || /\.pem$/i.test(raw);
  console.warn(
    looksLikePath
      ? "[bank] ENABLE_BANKING_PRIVATE_KEY indica un file che qui non esiste. Su Vercel incolla il testo del file .pem, da -----BEGIN a -----END: collegamento spento."
      : "[bank] ENABLE_BANKING_PRIVATE_KEY non e una chiave PEM ne un file leggibile. Incolla il testo del file .pem, da -----BEGIN a -----END: collegamento spento.",
  );
  return null;
}
