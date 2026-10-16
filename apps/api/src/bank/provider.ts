/**
 * Fonte bancaria in sola lettura (AIS, fase 2). L'interfaccia non conosce il
 * database: il provider parla con la banca, il livello dati decide cosa
 * salvare. Implementazioni: Enable Banking.
 */
import type { BankBalanceInput, BankTxInput } from "@pocketly/domain/bank";

export type HttpClient = (url: string, init: RequestInit) => Promise<Response>;

/** Banca (ASPSP) del catalogo: si identifica con nome e paese. */
export type Aspsp = {
  name: string;
  country: string;
  logo: string | null;
  /** Durata massima del consenso concessa dalla banca, in secondi. */
  maxConsentSeconds: number;
  /** Header PSU che la banca vuole quando l'utente e presente: tutti o nessuno. */
  requiredPsuHeaders: string[];
  beta: boolean;
};

export type ProviderAccount = {
  uid: string;
  iban: string | null;
  name: string | null;
  currency: string;
  /** Stabile tra un consenso e il successivo: serve al rinnovo. */
  identificationHash: string | null;
  /** CACC conto corrente, SVGS risparmio (i Pocket di Revolut), CARD carta. */
  cashAccountType: string | null;
};

/** Chi sta usando l'app adesso: con questi header i limiti della banca non contano. */
export type PsuContext = { ipAddress: string; userAgent: string };

export type FetchOptions = { psu?: PsuContext; requiredPsuHeaders?: string[] };

export type StartConsentInput = {
  aspsp: { name: string; country: string };
  validUntil: string;
  state: string;
  redirectUrl: string;
  language?: string;
};

export interface BankProvider {
  listInstitutions(country: string): Promise<Aspsp[]>;
  startConsent(input: StartConsentInput): Promise<{ url: string; authorizationId: string | null }>;
  completeConsent(
    code: string,
  ): Promise<{ sessionId: string; validUntil: string | null; accounts: ProviderAccount[] }>;
  fetchBalances(accountUid: string, options?: FetchOptions): Promise<BankBalanceInput[]>;
  fetchTransactions(
    accountUid: string,
    window: { dateFrom: string; strategy: "longest" | "default" },
    options?: FetchOptions,
  ): Promise<BankTxInput[]>;
  revoke(sessionId: string): Promise<void>;
}

export type BankProviderErrorCode =
  | "rate_limited"
  | "consent_expired"
  | "unauthorized"
  | "upstream"
  | "not_configured";

/**
 * Errore del provider. Il messaggio porta solo stato HTTP e codice della
 * banca: mai token, header o corpo della risposta.
 */
export class BankProviderError extends Error {
  constructor(
    readonly code: BankProviderErrorCode,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "BankProviderError";
  }
}
