/**
 * Collegamento di una banca dall'app. L'autorizzazione avviene per forza sul
 * sito della banca (PSD2): si apre nel browser dell'app e, al ritorno, il
 * sito di Pocketly (unico indirizzo registrato su Enable Banking) gira codice
 * e state all'app, che completa il collegamento con il suo token.
 */
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { api } from "./api";

export type BankConnectOutcome =
  | { status: "ok"; connectionId: string }
  | { status: "cancelled" }
  | { status: "denied" };

export async function connectBank(input: {
  aspspName: string;
  country: string;
  language: "it" | "en";
  replacesConnectionId?: string;
}): Promise<BankConnectOutcome> {
  // In Expo Go e `exp://…/--/bank`, nell'app installata `pocketly://bank`.
  const appRedirect = Linking.createURL("bank");
  const { url } = await api.post<{ url: string }>("/bank/connections", { ...input, appRedirect });

  const result = await WebBrowser.openAuthSessionAsync(url, appRedirect);
  if (result.type !== "success") return { status: "cancelled" };

  const params = Linking.parse(result.url).queryParams ?? {};
  const code = typeof params.code === "string" ? params.code : null;
  const state = typeof params.state === "string" ? params.state : null;
  if (!code || !state) return { status: params.error === "denied" ? "denied" : "cancelled" };

  const { connectionId } = await api.post<{ connectionId: string }>("/bank/callback", { code, state });
  return { status: "ok", connectionId };
}
