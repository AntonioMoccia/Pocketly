/**
 * Client di Enable Banking (https://enablebanking.com/docs/api/reference/).
 *
 * Ogni richiesta porta un JWT RS256 firmato con la chiave privata
 * dell'applicazione; il token si riusa finche mancano piu di 5 minuti alla
 * scadenza. Niente dipendenze: firma con node:crypto, rete con fetch.
 */
import { createSign } from "node:crypto";
import type { BankBalanceInput, BankTxInput } from "@pocketly/domain/bank";
import {
  BankProviderError,
  type Aspsp,
  type BankProvider,
  type FetchOptions,
  type HttpClient,
  type ProviderAccount,
  type StartConsentInput,
} from "./provider";

const BASE_URL = "https://api.enablebanking.com";
const TOKEN_TTL_SECONDS = 3600;
/** Un conto con migliaia di movimenti resta sotto questo numero di pagine. */
const MAX_PAGES = 200;

export type EnableBankingConfig = { appId: string; privateKeyPem: string; baseUrl?: string };

type Json = Record<string, unknown>;

export class EnableBankingProvider implements BankProvider {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly config: EnableBankingConfig,
    private readonly http: HttpClient = (url, init) => fetch(url, init),
    private readonly now: () => number = Date.now,
  ) {}

  async listInstitutions(country: string): Promise<Aspsp[]> {
    const params = new URLSearchParams({ country, psu_type: "personal" });
    const body = await this.request("GET", `/aspsps?${params}`);
    return asArray(body.aspsps).map((row) => ({
      name: str(row.name) ?? "",
      country: str(row.country) ?? country,
      logo: str(row.logo),
      maxConsentSeconds: Number(row.maximum_consent_validity) || 90 * 86_400,
      requiredPsuHeaders: asArray<unknown>(row.required_psu_headers).map(String),
      beta: row.beta === true,
    }));
  }

  async startConsent(input: StartConsentInput) {
    const body = await this.request("POST", "/auth", {
      access: { valid_until: input.validUntil },
      aspsp: input.aspsp,
      state: input.state,
      redirect_url: input.redirectUrl,
      psu_type: "personal",
      ...(input.language ? { language: input.language } : {}),
    });
    const url = str(body.url);
    if (!url) throw new BankProviderError("upstream", "Risposta di /auth senza url");
    return { url, authorizationId: str(body.authorization_id) };
  }

  async completeConsent(code: string) {
    const body = await this.request("POST", "/sessions", { code });
    const sessionId = str(body.session_id);
    if (!sessionId) throw new BankProviderError("upstream", "Risposta di /sessions senza session_id");
    const access = isJson(body.access) ? body.access : {};
    const accounts: ProviderAccount[] = asArray(body.accounts).map((row) => {
      const accountId = isJson(row.account_id) ? row.account_id : {};
      return {
        uid: str(row.uid) ?? "",
        iban: str(accountId.iban),
        // `name` e spesso l'intestatario, uguale per tutti i conti: il nome
        // del conto (o del Pocket, per Revolut) sta in `details` o `product`.
        // Un conto corrente senza nome proprio (i conti in valuta di Revolut)
        // si chiama per la sua valuta.
        name:
          str(row.details) ??
          str(row.product) ??
          (row.cash_account_type === "CACC" ? `Conto ${(str(row.currency) ?? "EUR").toUpperCase()}` : null) ??
          str(row.name),
        currency: (str(row.currency) ?? "EUR").toUpperCase(),
        identificationHash: str(row.identification_hash),
        cashAccountType: str(row.cash_account_type),
      };
    });
    return {
      sessionId,
      validUntil: str(access.valid_until),
      accounts: accounts.filter((account) => account.uid !== ""),
    };
  }

  async fetchBalances(accountUid: string, options: FetchOptions = {}): Promise<BankBalanceInput[]> {
    const body = await this.request(
      "GET",
      `/accounts/${encodeURIComponent(accountUid)}/balances`,
      undefined,
      options,
    );
    return asArray(body.balances).map((row) => {
      const amount = isJson(row.balance_amount) ? row.balance_amount : {};
      return {
        type: str(row.balance_type) ?? "",
        amount: { currency: str(amount.currency) ?? "", amount: str(amount.amount) ?? "" },
        referenceDate: str(row.reference_date) ?? undefined,
      };
    });
  }

  async fetchTransactions(
    accountUid: string,
    window: { dateFrom: string; strategy: "longest" | "default" },
    options: FetchOptions = {},
  ): Promise<BankTxInput[]> {
    const out: BankTxInput[] = [];
    let continuationKey: string | null = null;

    // Pagine finche c'e una chiave: anche una pagina vuota puo averne una.
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const params = new URLSearchParams({ date_from: window.dateFrom, strategy: window.strategy });
      if (continuationKey) params.set("continuation_key", continuationKey);
      const body = await this.request(
        "GET",
        `/accounts/${encodeURIComponent(accountUid)}/transactions?${params}`,
        undefined,
        options,
      );
      out.push(...asArray(body.transactions).map(toTxInput));
      continuationKey = str(body.continuation_key);
      if (!continuationKey) return out;
    }
    throw new BankProviderError("upstream", "Troppe pagine di movimenti");
  }

  async revoke(sessionId: string): Promise<void> {
    await this.request("DELETE", `/sessions/${encodeURIComponent(sessionId)}`);
  }

  // -------------------------------------------------------------------------

  private async request(
    method: string,
    path: string,
    body?: unknown,
    options: FetchOptions = {},
  ): Promise<Json> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.jwt()}`,
      accept: "application/json",
      ...psuHeaders(options),
    };
    if (body !== undefined) headers["content-type"] = "application/json";

    let response: Response;
    try {
      response = await this.http(`${this.config.baseUrl ?? BASE_URL}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new BankProviderError("upstream", `Enable Banking non raggiungibile (${method})`);
    }

    const text = await response.text();
    let json: Json = {};
    try {
      const parsed: unknown = text ? JSON.parse(text) : {};
      if (isJson(parsed)) json = parsed;
    } catch {
      json = {};
    }

    if (response.ok) return json;
    // Il codice della banca finisce nei log: solo se ha la forma attesa.
    const code = str(json.error) ?? str(json.code);
    throw toError(response.status, code && /^[A-Z0-9_]{1,64}$/.test(code) ? code : null);
  }

  /** JWT RS256: header con kid, claim iss/aud/iat/exp. Riusato finche e fresco. */
  private jwt(): string {
    const nowSeconds = Math.floor(this.now() / 1000);
    if (this.token && this.token.expiresAt - nowSeconds > 300) return this.token.value;

    const header = encode({ typ: "JWT", alg: "RS256", kid: this.config.appId });
    const claims = encode({
      iss: "enablebanking.com",
      aud: "api.enablebanking.com",
      iat: nowSeconds,
      exp: nowSeconds + TOKEN_TTL_SECONDS,
    });
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${claims}`);
    const signature = signer.sign(this.config.privateKeyPem).toString("base64url");

    const value = `${header}.${claims}.${signature}`;
    this.token = { value, expiresAt: nowSeconds + TOKEN_TTL_SECONDS };
    return value;
  }
}

function toError(status: number, code: string | null): BankProviderError {
  const label = `Enable Banking ${status}${code ? ` ${code}` : ""}`;
  if (status === 429 || code === "ASPSP_RATE_LIMIT_EXCEEDED") {
    return new BankProviderError("rate_limited", label, 6 * 3600);
  }
  if (code && /SESSION|CONSENT|EXPIRED|REVOKED|AUTHORI[SZ]ATION/i.test(code)) {
    return new BankProviderError("consent_expired", label);
  }
  if (status === 401 || status === 403) return new BankProviderError("unauthorized", label);
  return new BankProviderError("upstream", label);
}

/** Header PSU: tutti quelli che la banca chiede, o nessuno. */
function psuHeaders(options: FetchOptions): Record<string, string> {
  if (!options.psu) return {};
  const available: Record<string, string> = {
    "psu-ip-address": options.psu.ipAddress,
    "psu-user-agent": options.psu.userAgent,
  };
  const required = (options.requiredPsuHeaders ?? []).map((name) => name.toLowerCase());
  if (!required.every((name) => name in available)) return {};
  return available;
}

function toTxInput(row: Json): BankTxInput {
  const amount = isJson(row.transaction_amount) ? row.transaction_amount : {};
  const creditor = isJson(row.creditor) ? row.creditor : {};
  const debtor = isJson(row.debtor) ? row.debtor : {};
  return {
    entryReference: str(row.entry_reference) ?? undefined,
    amount: { currency: str(amount.currency) ?? "", amount: str(amount.amount) ?? "" },
    creditDebit: row.credit_debit_indicator === "CRDT" ? "CRDT" : "DBIT",
    status: str(row.status) ?? "",
    bookingDate: str(row.booking_date) ?? undefined,
    valueDate: str(row.value_date) ?? undefined,
    transactionDate: str(row.transaction_date) ?? undefined,
    creditorName: str(creditor.name) ?? undefined,
    debtorName: str(debtor.name) ?? undefined,
    remittance: asArray<unknown>(row.remittance_information).map(String),
    note: str(row.note) ?? undefined,
    bankCodeDescription:
      str((isJson(row.bank_transaction_code) ? row.bank_transaction_code : {}).description) ?? undefined,
  };
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray<T = Json>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}
