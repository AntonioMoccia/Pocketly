import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EnableBankingProvider } from "@api/bank/enable-banking";
import { BankProviderError, type HttpClient } from "@api/bank/provider";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

type Call = { url: string; init: RequestInit };

/** HTTP finto: risponde in ordine con le risposte date e registra le chiamate. */
function fakeHttp(responses: { status?: number; body: unknown }[]) {
  const calls: Call[] = [];
  const http: HttpClient = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error(`chiamata inattesa a ${url}`);
    return new Response(JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { http, calls };
}

const NOW = Date.parse("2026-10-15T12:00:00Z");

function provider(http: HttpClient) {
  return new EnableBankingProvider({ appId: "app-123", privateKeyPem }, http, () => NOW);
}

function header(call: Call, name: string): string | null {
  return new Headers(call.init.headers).get(name);
}

describe("EnableBankingProvider: autenticazione", () => {
  it("firma un JWT RS256 con kid, iss, aud e scadenza", async () => {
    const { http, calls } = fakeHttp([{ body: { aspsps: [] } }]);
    await provider(http).listInstitutions("IT");

    const token = header(calls[0]!, "authorization")?.replace(/^Bearer /, "") ?? "";
    const [h, b, s] = token.split(".");
    const head = JSON.parse(Buffer.from(h!, "base64url").toString());
    const body = JSON.parse(Buffer.from(b!, "base64url").toString());
    expect(head).toEqual({ typ: "JWT", alg: "RS256", kid: "app-123" });
    expect(body.iss).toBe("enablebanking.com");
    expect(body.aud).toBe("api.enablebanking.com");
    expect(body.iat).toBe(NOW / 1000);
    expect(body.exp - body.iat).toBe(3600);

    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${h}.${b}`);
    expect(verifier.verify(publicKey, Buffer.from(s!, "base64url"))).toBe(true);
  });
});

describe("EnableBankingProvider: banche e consenso", () => {
  it("elenca le banche del paese per privati", async () => {
    const { http, calls } = fakeHttp([
      {
        body: {
          aspsps: [
            {
              name: "Mock ASPSP",
              country: "IT",
              logo: "https://logo",
              maximum_consent_validity: 15552000,
              required_psu_headers: ["psu-ip-address"],
              beta: false,
            },
          ],
        },
      },
    ]);
    const banks = await provider(http).listInstitutions("IT");
    expect(calls[0]!.url).toBe("https://api.enablebanking.com/aspsps?country=IT&psu_type=personal");
    expect(banks).toEqual([
      {
        name: "Mock ASPSP",
        country: "IT",
        logo: "https://logo",
        maxConsentSeconds: 15552000,
        requiredPsuHeaders: ["psu-ip-address"],
        beta: false,
      },
    ]);
  });

  it("avvia il consenso con il body atteso", async () => {
    const { http, calls } = fakeHttp([{ body: { url: "https://bank/login", authorization_id: "a1" } }]);
    const result = await provider(http).startConsent({
      aspsp: { name: "Mock ASPSP", country: "IT" },
      validUntil: "2027-04-13T12:00:00+00:00",
      state: "st",
      redirectUrl: "http://localhost:3000/accounts/bank/callback",
      language: "it",
    });
    expect(result).toEqual({ url: "https://bank/login", authorizationId: "a1" });
    expect(calls[0]!.url).toBe("https://api.enablebanking.com/auth");
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      access: { valid_until: "2027-04-13T12:00:00+00:00" },
      aspsp: { name: "Mock ASPSP", country: "IT" },
      state: "st",
      redirect_url: "http://localhost:3000/accounts/bank/callback",
      psu_type: "personal",
      language: "it",
    });
  });

  it("il nome del conto viene da details o product, non dall'intestatario", async () => {
    const { http } = fakeHttp([
      {
        body: {
          session_id: "s",
          accounts: [
            { uid: "a", name: "Antonio Moccia", details: "Vacanze", currency: "EUR", cash_account_type: "SVGS" },
            { uid: "b", name: "Antonio Moccia", product: "Conto corrente", currency: "EUR", cash_account_type: "CACC" },
            { uid: "c", name: "Antonio Moccia", currency: "CHF", cash_account_type: "CACC" },
          ],
        },
      },
    ]);
    const session = await provider(http).completeConsent("c");
    expect(session.accounts.map((account) => account.name)).toEqual([
      "Vacanze",
      "Conto corrente",
      "Conto CHF",
    ]);
    expect(session.accounts.map((account) => account.cashAccountType)).toEqual(["SVGS", "CACC", "CACC"]);
  });

  it("crea la sessione e normalizza i conti", async () => {
    const { http } = fakeHttp([
      {
        body: {
          session_id: "sess-1",
          access: { valid_until: "2027-04-13T12:00:00+00:00" },
          accounts: [
            {
              uid: "acc-1",
              account_id: { iban: "IT60X0542811101000000123456" },
              name: "Conto",
              currency: "EUR",
              identification_hash: "hash-1",
            },
          ],
        },
      },
    ]);
    const session = await provider(http).completeConsent("code-1");
    expect(session).toEqual({
      sessionId: "sess-1",
      validUntil: "2027-04-13T12:00:00+00:00",
      accounts: [
        {
          uid: "acc-1",
          iban: "IT60X0542811101000000123456",
          name: "Conto",
          currency: "EUR",
          identificationHash: "hash-1",
          cashAccountType: null,
        },
      ],
    });
  });
});

describe("EnableBankingProvider: saldi e movimenti", () => {
  it("legge i saldi", async () => {
    const { http, calls } = fakeHttp([
      {
        body: {
          balances: [
            {
              balance_amount: { currency: "EUR", amount: "1234.56" },
              balance_type: "CLBD",
              reference_date: "2026-10-14",
            },
          ],
        },
      },
    ]);
    const balances = await provider(http).fetchBalances("acc/1");
    expect(calls[0]!.url).toBe("https://api.enablebanking.com/accounts/acc%2F1/balances");
    expect(balances).toEqual([
      { type: "CLBD", amount: { currency: "EUR", amount: "1234.56" }, referenceDate: "2026-10-14" },
    ]);
  });

  it("segue continuation_key finche c'e, con gli stessi parametri", async () => {
    const raw = (ref: string) => ({
      entry_reference: ref,
      transaction_amount: { currency: "EUR", amount: "5.00" },
      credit_debit_indicator: "DBIT",
      status: "BOOK",
      booking_date: "2026-10-01",
      creditor: { name: "Bar" },
      remittance_information: ["Caffe"],
    });
    const { http, calls } = fakeHttp([
      { body: { transactions: [raw("r1")], continuation_key: "k1" } },
      { body: { transactions: [], continuation_key: "k2" } },
      { body: { transactions: [raw("r2")], continuation_key: null } },
    ]);
    const rows = await provider(http).fetchTransactions("acc-1", {
      dateFrom: "2026-07-17",
      strategy: "longest",
    });
    expect(rows.map((row) => row.entryReference)).toEqual(["r1", "r2"]);
    expect(rows[0]).toMatchObject({
      amount: { currency: "EUR", amount: "5.00" },
      creditDebit: "DBIT",
      status: "BOOK",
      bookingDate: "2026-10-01",
      creditorName: "Bar",
      remittance: ["Caffe"],
    });
    expect(calls.map((call) => new URL(call.url).searchParams.get("continuation_key"))).toEqual([
      null,
      "k1",
      "k2",
    ]);
    for (const call of calls) {
      const params = new URL(call.url).searchParams;
      expect(params.get("date_from")).toBe("2026-07-17");
      expect(params.get("strategy")).toBe("longest");
    }
  });

  it("manda gli header PSU solo se coprono tutti quelli richiesti dalla banca", async () => {
    const psu = { ipAddress: "192.168.1.10", userAgent: "Mozilla" };

    const covered = fakeHttp([{ body: { balances: [] } }]);
    await provider(covered.http).fetchBalances("a", {
      psu,
      requiredPsuHeaders: ["psu-ip-address", "psu-user-agent"],
    });
    expect(header(covered.calls[0]!, "psu-ip-address")).toBe("192.168.1.10");
    expect(header(covered.calls[0]!, "psu-user-agent")).toBe("Mozilla");

    const partial = fakeHttp([{ body: { balances: [] } }]);
    await provider(partial.http).fetchBalances("a", {
      psu,
      requiredPsuHeaders: ["psu-ip-address", "psu-geo-location"],
    });
    expect(header(partial.calls[0]!, "psu-ip-address")).toBeNull();
  });
});

describe("EnableBankingProvider: errori", () => {
  it("il limite della banca diventa rate_limited", async () => {
    const { http } = fakeHttp([
      { status: 429, body: { error: "ASPSP_RATE_LIMIT_EXCEEDED", message: "Too many" } },
    ]);
    await expect(provider(http).fetchBalances("a")).rejects.toMatchObject({
      code: "rate_limited",
    });
  });

  it("una sessione scaduta diventa consent_expired", async () => {
    const { http } = fakeHttp([
      { status: 401, body: { error: "EXPIRED_SESSION", message: "Session expired" } },
    ]);
    await expect(provider(http).fetchBalances("a")).rejects.toMatchObject({
      code: "consent_expired",
    });
  });

  it("il messaggio d'errore non contiene il token", async () => {
    const { http, calls } = fakeHttp([{ status: 500, body: { message: "boom" } }]);
    const error = await provider(http)
      .fetchBalances("a")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BankProviderError);
    const token = header(calls[0]!, "authorization") ?? "";
    expect(String((error as Error).message)).not.toContain(token.slice(7, 40));
    expect((error as BankProviderError).code).toBe("upstream");
  });
});
