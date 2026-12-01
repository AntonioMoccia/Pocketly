import { describe, expect, it } from "vitest";
import {
  clampConsentValidUntil,
  appBankState,
  bankStateAppRedirect,
  consentStatus,
  mapBankTransactions,
  parseBankAmount,
  pickBalance,
  syncWindow,
  type BankTxInput,
} from "../src/bank";

const tx = (patch: Partial<BankTxInput> = {}): BankTxInput => ({
  entryReference: "ref-1",
  amount: { currency: "EUR", amount: "12.50" },
  creditDebit: "DBIT",
  status: "BOOK",
  bookingDate: "2026-10-01",
  remittance: ["CONAD SUPERSTORE"],
  creditorName: "Conad",
  ...patch,
});

describe("parseBankAmount", () => {
  it("converte la stringa decimale in centesimi senza float", () => {
    expect(parseBankAmount("12.50", "EUR")).toBe(1250);
    expect(parseBankAmount("0.1", "EUR")).toBe(10);
    expect(parseBankAmount("1000", "EUR")).toBe(100000);
    expect(parseBankAmount("-3.07", "EUR")).toBe(-307);
    expect(parseBankAmount("19.99", "EUR")).toBe(1999);
  });

  it("rispetta i decimali della valuta", () => {
    expect(parseBankAmount("1500", "JPY")).toBe(1500);
  });

  it("accetta zeri oltre i decimali della valuta, rifiuta cifre significative", () => {
    expect(parseBankAmount("12.500", "EUR")).toBe(1250);
    expect(parseBankAmount("100.00", "JPY")).toBe(100);
    expect(parseBankAmount("1.234", "EUR")).toBeNull();
  });

  it("rifiuta stringhe non valide", () => {
    expect(parseBankAmount("abc", "EUR")).toBeNull();
    expect(parseBankAmount("", "EUR")).toBeNull();
    expect(parseBankAmount("1,50", "EUR")).toBeNull();
  });
});

describe("mapBankTransactions", () => {
  it("un addebito diventa un importo negativo, un accredito positivo", () => {
    const [debit, credit] = mapBankTransactions([
      tx(),
      tx({ entryReference: "ref-2", creditDebit: "CRDT", amount: { currency: "EUR", amount: "508.00" } }),
    ]);
    expect(debit?.amountCents).toBe(-1250);
    expect(debit?.kind).toBe("expense");
    expect(credit?.amountCents).toBe(50800);
    expect(credit?.kind).toBe("income");
  });

  it("scarta i movimenti non contabilizzati", () => {
    expect(mapBankTransactions([tx({ status: "PDNG" })])).toEqual([]);
  });

  it("descrizione dalla causale, controparte dal creditore o dal debitore", () => {
    const [debit] = mapBankTransactions([tx()]);
    expect(debit?.description).toBe("CONAD SUPERSTORE");
    expect(debit?.counterparty).toBe("Conad");

    const [credit] = mapBankTransactions([
      tx({ creditDebit: "CRDT", remittance: [], debtorName: "ACME Srl", creditorName: undefined }),
    ]);
    expect(credit?.description).toBe("ACME Srl");
    expect(credit?.counterparty).toBe("ACME Srl");
  });

  it("data contabile, altrimenti valuta, altrimenti data operazione", () => {
    const [a] = mapBankTransactions([tx({ bookingDate: undefined, valueDate: "2026-10-02" })]);
    expect(a?.bookedDate).toBe("2026-10-02");
    const [b] = mapBankTransactions([
      tx({ bookingDate: undefined, valueDate: undefined, transactionDate: "2026-10-03" }),
    ]);
    expect(b?.bookedDate).toBe("2026-10-03");
    expect(mapBankTransactions([tx({ bookingDate: undefined })])).toEqual([]);
  });

  it("usa entry_reference come riferimento di deduplica", () => {
    expect(mapBankTransactions([tx()])[0]?.providerRef).toBe("eb:ref-1");
  });

  it("senza entry_reference il riferimento e deterministico e distingue le righe identiche", () => {
    const rows = [tx({ entryReference: undefined }), tx({ entryReference: undefined })];
    const first = mapBankTransactions(rows);
    const second = mapBankTransactions(rows);
    expect(first.map((row) => row.providerRef)).toEqual(second.map((row) => row.providerRef));
    expect(first[0]?.providerRef).not.toBe(first[1]?.providerRef);
  });

  it("un entry_reference ripetuto nella stessa risposta non fa perdere movimenti", () => {
    const rows = mapBankTransactions([
      tx({ entryReference: "batch-1", amount: { currency: "EUR", amount: "5.00" } }),
      tx({ entryReference: "batch-1", amount: { currency: "EUR", amount: "7.00" } }),
    ]);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.providerRef)).size).toBe(2);
  });

  it("tronca descrizioni e controparti troppo lunghe", () => {
    const [row] = mapBankTransactions([
      tx({ remittance: ["x".repeat(2000)], creditorName: "y".repeat(500) }),
    ]);
    expect(row?.description.length).toBe(500);
    expect(row?.counterparty?.length).toBe(200);
  });

  it("scarta importi illeggibili invece di inventarli", () => {
    expect(mapBankTransactions([tx({ amount: { currency: "EUR", amount: "n/a" } })])).toEqual([]);
  });
});

describe("pickBalance", () => {
  const balance = (type: string, amount: string) => ({
    type,
    amount: { currency: "EUR", amount },
    referenceDate: "2026-10-14",
  });

  it("preferisce il saldo contabile, poi il disponibile", () => {
    expect(pickBalance([balance("ITAV", "10.00"), balance("CLBD", "12.00")])?.amountCents).toBe(1200);
    expect(pickBalance([balance("XPCD", "9.00"), balance("ITAV", "10.00")])?.amountCents).toBe(1000);
  });

  it("ripiega sul primo leggibile, o niente", () => {
    expect(pickBalance([balance("OTHR", "5.00")])?.amountCents).toBe(500);
    expect(pickBalance([])).toBeNull();
  });
});

describe("consentStatus", () => {
  const now = new Date("2026-10-15T12:00:00Z");
  it("avvisa negli ultimi 14 giorni e segnala lo scaduto", () => {
    expect(consentStatus("2027-01-01T00:00:00Z", now)).toBe("ok");
    expect(consentStatus("2026-10-29T11:00:00Z", now)).toBe("expiring");
    expect(consentStatus("2026-10-15T11:59:59Z", now)).toBe("expired");
    expect(consentStatus(null, now)).toBe("expired");
  });
});

describe("clampConsentValidUntil", () => {
  it("non supera il massimo della banca e porta il fuso", () => {
    const now = new Date("2026-10-15T12:00:00Z");
    const value = clampConsentValidUntil(now, 180 * 86400);
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/);
    expect(new Date(value).getTime()).toBeLessThan(now.getTime() + 180 * 86400 * 1000);
    expect(new Date(value).getTime()).toBeGreaterThan(now.getTime() + 179 * 86400 * 1000);
  });
});

describe("syncWindow", () => {
  it("il primo giro chiede lo storico piu lungo, ma non prima dei movimenti gia presenti", () => {
    expect(syncWindow({ lastSyncedDate: null, lastExistingDate: null, today: "2026-10-15" })).toEqual({
      dateFrom: "2026-07-17",
      strategy: "longest",
    });
    expect(
      syncWindow({ lastSyncedDate: null, lastExistingDate: "2026-10-09", today: "2026-10-15" }),
    ).toEqual({ dateFrom: "2026-10-10", strategy: "longest" });
  });

  it("un movimento con data futura non sposta la finestra nel futuro", () => {
    expect(
      syncWindow({ lastSyncedDate: null, lastExistingDate: "2026-10-22", today: "2026-10-15" }),
    ).toEqual({ dateFrom: "2026-10-15", strategy: "longest" });
  });

  it("i giri successivi ripartono qualche giorno prima dell'ultimo movimento", () => {
    expect(
      syncWindow({ lastSyncedDate: "2026-10-14", lastExistingDate: "2026-10-14", today: "2026-10-15" }),
    ).toEqual({ dateFrom: "2026-10-11", strategy: "default" });
  });
});

describe("state del collegamento partito dall'app", () => {
  const random = "r".repeat(43);

  it("porta con se il rimando all'app e lo si rilegge", () => {
    const state = appBankState("exp://192.168.2.127:8081/--/bank", random);
    expect(state).toMatch(/^app\.[A-Za-z0-9_-]+\.r{43}$/);
    expect(bankStateAppRedirect(state)).toBe("exp://192.168.2.127:8081/--/bank");
    expect(bankStateAppRedirect(appBankState("pocketly://bank", random))).toBe("pocketly://bank");
  });

  it("uno state del sito non ha rimando", () => {
    expect(bankStateAppRedirect(random)).toBeNull();
  });

  it("solo schemi dell'app: un indirizzo web non diventa un rimando", () => {
    expect(() => appBankState("https://evil.example/steal", random)).toThrow();
    const forged = `app.${btoa("https://evil.example/steal").replace(/=+$/, "")}.${random}`;
    expect(bankStateAppRedirect(forged)).toBeNull();
    expect(bankStateAppRedirect("app.%%%." + random)).toBeNull();
  });
});

describe("causale di riserva", () => {
  const base = {
    amount: { currency: "EUR", amount: "12.00" },
    creditDebit: "DBIT" as const,
    status: "BOOK",
    bookingDate: "2026-11-20",
  };
  it("senza causale ne controparte usa la nota o il tipo di operazione, senza cambiare l'impronta", () => {
    const [bare] = mapBankTransactions([{ ...base }]);
    const [noted] = mapBankTransactions([{ ...base, note: "Acquisto ETF", bankCodeDescription: "Trade" }]);
    const [typed] = mapBankTransactions([{ ...base, bankCodeDescription: "Card payment" }]);
    expect(bare?.description).toBe("—");
    expect(noted?.description).toBe("Acquisto ETF");
    expect(typed?.description).toBe("Card payment");
    expect(noted?.providerRef).toBe(bare?.providerRef);
  });
});
