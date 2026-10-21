/**
 * Accesso come Nextcloud: l'app apre la pagina `/connect` del server nel
 * browser, l'utente entra li (password, secondo fattore, passkey) e concede
 * l'accesso; il sito torna all'app con un codice monouso, che l'app scambia
 * con il suo token.
 *
 * PKCE: l'app tiene per se un segreto casuale e manda al sito solo la sua
 * impronta SHA-256. Senza il segreto il codice non vale nulla, anche se
 * un'altra app intercettasse il rimando.
 */
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { api, ApiError, normalizeServer, saveServer } from "./api";

export type ConnectOutcome =
  | { status: "ok"; token: string }
  | { status: "cancelled" }
  | { status: "denied" };

function base64url(base64: string): string {
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function pkcePair() {
  const verifier = base64url(bytesToBase64(Crypto.getRandomBytes(32)));
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return { verifier, challenge: base64url(digest) };
}

/** Il server risponde ed e Pocketly? Prima di aprire il browser. */
async function checkServer(): Promise<void> {
  try {
    await api.get("/health");
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) throw error;
    // Risponde, ma non e l'API di Pocketly (o non e raggiungibile da qui).
    throw new ApiError(0, "notPocketly", { code: "notPocketly" });
  }
}

export async function connectToServer(rawServer: string): Promise<ConnectOutcome> {
  const server = normalizeServer(rawServer);
  await saveServer(server);
  await checkServer();

  const { verifier, challenge } = await pkcePair();
  // In Expo Go e `exp://…/--/auth`, nell'app installata `pocketly://auth`.
  const redirect = Linking.createURL("auth");
  const device = Device.deviceName ?? Device.modelName ?? "Pocketly";
  const query = new URLSearchParams({ challenge, redirect, device });

  const result = await WebBrowser.openAuthSessionAsync(`${server}/connect?${query}`, redirect);
  if (result.type !== "success") return { status: "cancelled" };

  const params = Linking.parse(result.url).queryParams ?? {};
  const code = typeof params.code === "string" ? params.code : null;
  if (!code) return { status: params.error === "denied" ? "denied" : "cancelled" };

  const { token } = await api.post<{ token: string }>("/auth/app/token", { code, verifier });
  return { status: "ok", token };
}
