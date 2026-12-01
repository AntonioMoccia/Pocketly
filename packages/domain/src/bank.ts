/**
 * Collegamento bancario in sola lettura (fase 2): dai dati di un provider
 * AIS (Enable Banking) alle forme di Pocketly. Funzioni pure, senza rete e
 * senza database: le chiamate le fa l'API.
 */
import { addDays, type IsoDate } from "./date";
import { currencyDigits } from "./money";
import { fingerprint } from "./csv";

/** Movimento come arriva dal provider, gia tolto dal formato di rete. */
export type BankTxInput = {
  entryReference?: string;
  amount: { currency: string; amount: string };
  creditDebit: "CRDT" | "DBIT";
  /** BOOK contabilizzato, PDNG in attesa. */
  status: string;
  bookingDate?: string;
  valueDate?: string;
  transactionDate?: string;
  creditorName?: string;
  debtorName?: string;
  remittance?: string[];
  /** Nota della banca sul movimento: alcune banche mettono qui la causale. */
  note?: string;
  /** Descrizione del tipo di operazione ("Card payment", "Interest"). */
  bankCodeDescription?: string;
};

export type MappedBankTx = {
  bookedDate: IsoDate;
  amountCents: number;
  currency: string;
  description: string;
  counterparty: string | null;
  /** Chiave di deduplica: stessa riga, stesso valore a ogni sync. */
  providerRef: string;
  kind: "income" | "expense";
};

export type BankBalanceInput = {
  type: string;
  amount: { currency: string; amount: string };
  referenceDate?: string;
};

/**
 * Importo decimale come stringa ("-12.50") in unita minori. Niente float:
 * le cifre si leggono e si contano. Una stringa ambigua e `null`, non un
 * numero inventato.
 */
export function parseBankAmount(amount: string, currency: string): number | null {
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!match) return null;
  const digits = currencyDigits(currency);
  // Zeri in coda oltre i decimali della valuta ("12.500" in EUR) sono
  // innocui; una cifra significativa in piu no.
  const raw = match[3] ?? "";
  if (/[1-9]/.test(raw.slice(digits))) return null;
  const fraction = raw.slice(0, digits);
  const minor = Number(match[2] + fraction.padEnd(digits, "0"));
  if (!Number.isSafeInteger(minor)) return null;
  return match[1] === "-" ? -minor : minor;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

function firstDate(...values: (string | undefined)[]): IsoDate | null {
  for (const value of values) {
    if (value && ISO_DATE.test(value)) return value.slice(0, 10);
  }
  return null;
}

function clean(value: string | undefined | null, max = 500): string {
  return (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * Movimenti del provider in righe di Pocketly. Restano fuori quelli non
 * contabilizzati (cambiano o spariscono) e quelli senza data o importo.
 * Senza `entry_reference` il riferimento si ricava dal contenuto, con un
 * contatore per le righe identiche nella stessa risposta.
 */
export function mapBankTransactions(rows: BankTxInput[]): MappedBankTx[] {
  const seen = new Map<string, number>();
  const out: MappedBankTx[] = [];

  // Alcune banche ripetono lo stesso entry_reference per movimenti diversi
  // (uno per lotto o per giorno): in quel caso non identifica la riga, e si
  // usa l'impronta del contenuto.
  const refCount = new Map<string, number>();
  for (const row of rows) {
    if (row.entryReference) refCount.set(row.entryReference, (refCount.get(row.entryReference) ?? 0) + 1);
  }

  for (const row of rows) {
    if (row.status !== "BOOK") continue;
    const bookedDate = firstDate(row.bookingDate, row.valueDate, row.transactionDate);
    if (!bookedDate) continue;

    const currency = row.amount.currency.trim().toUpperCase();
    const parsed = parseBankAmount(row.amount.amount, currency);
    if (parsed === null) continue;
    const amountCents = row.creditDebit === "DBIT" ? -Math.abs(parsed) : Math.abs(parsed);

    // La controparte e chi riceve per un addebito, chi paga per un accredito.
    const counterparty =
      clean(row.creditDebit === "DBIT" ? row.creditorName : row.debtorName, 200) || null;
    // L'impronta resta quella di sempre (causale o controparte): cosi un
    // movimento gia importato si riconosce anche se ora ha un testo migliore.
    const basis = clean((row.remittance ?? []).filter(Boolean).join(" ")) || counterparty || "—";
    const description =
      basis !== "—" ? basis : clean(row.note) || clean(row.bankCodeDescription) || "—";

    let providerRef: string;
    if (row.entryReference && refCount.get(row.entryReference) === 1) {
      providerRef = `eb:${row.entryReference}`;
    } else {
      const base = `fp:${fingerprint({ date: bookedDate, amountCents, description: basis, counterparty })}`;
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      providerRef = count === 0 ? base : `${base}#${count}`;
    }

    out.push({
      bookedDate,
      amountCents,
      currency,
      description,
      counterparty,
      providerRef,
      kind: amountCents >= 0 ? "income" : "expense",
    });
  }
  return out;
}

/** Saldo contabile, poi disponibile, poi atteso; altrimenti il primo leggibile. */
const BALANCE_PRIORITY = ["CLBD", "ITAV", "XPCD", "CLAV", "ITBD"];

export function pickBalance(
  balances: BankBalanceInput[],
): { amountCents: number; currency: string; referenceDate: IsoDate | null; type: string } | null {
  const ranked = [...balances].sort((a, b) => rank(a.type) - rank(b.type));
  for (const balance of ranked) {
    const currency = balance.amount.currency.trim().toUpperCase();
    const amountCents = parseBankAmount(balance.amount.amount, currency);
    if (amountCents === null) continue;
    return {
      amountCents,
      currency,
      referenceDate: firstDate(balance.referenceDate),
      type: balance.type,
    };
  }
  return null;
}

function rank(type: string): number {
  const index = BALANCE_PRIORITY.indexOf(type);
  return index === -1 ? BALANCE_PRIORITY.length : index;
}

export type ConsentStatus = "ok" | "expiring" | "expired";

/** Stato del consenso: avviso negli ultimi `warnDays` giorni. */
export function consentStatus(
  validUntil: string | Date | null,
  now: Date = new Date(),
  warnDays = 14,
): ConsentStatus {
  if (!validUntil) return "expired";
  const end = new Date(validUntil).getTime();
  if (!Number.isFinite(end) || end <= now.getTime()) return "expired";
  return end - now.getTime() <= warnDays * 86_400_000 ? "expiring" : "ok";
}

/**
 * Scadenza da chiedere alla banca: il massimo che concede, meno un margine
 * per gli orologi non allineati. Formato RFC 3339 con il fuso esplicito.
 */
export function clampConsentValidUntil(now: Date, maxSeconds: number): string {
  const seconds = Math.max(3600, maxSeconds - 3600);
  const end = new Date(now.getTime() + seconds * 1000);
  return `${end.toISOString().slice(0, 19)}+00:00`;
}

const FIRST_SYNC_DAYS = 90;
const OVERLAP_DAYS = 3;

/**
 * Da che data chiedere i movimenti. Il primo giro prende lo storico piu
 * lungo, ma non prima dei movimenti gia presenti sul conto (un import CSV):
 * le due fonti hanno riferimenti diversi e creerebbero doppioni. I giri
 * successivi si sovrappongono di qualche giorno, perche le banche
 * contabilizzano in ritardo; i doppioni li scarta l'indice unico.
 */
export function syncWindow(input: {
  lastSyncedDate: IsoDate | null;
  lastExistingDate: IsoDate | null;
  today: IsoDate;
}): { dateFrom: IsoDate; strategy: "longest" | "default" } {
  if (input.lastSyncedDate) {
    return { dateFrom: addDays(input.lastSyncedDate, -OVERLAP_DAYS), strategy: "default" };
  }
  const earliest = addDays(input.today, -FIRST_SYNC_DAYS);
  const afterExisting = input.lastExistingDate ? addDays(input.lastExistingDate, 1) : null;
  let dateFrom = afterExisting && afterExisting > earliest ? afterExisting : earliest;
  // Un movimento con data futura (inserito a mano) non sposta la finestra oltre oggi.
  if (dateFrom > input.today) dateFrom = input.today;
  return { dateFrom, strategy: "longest" };
}

/**
 * Collegamento partito dall'app: il ritorno dalla banca arriva al sito (unico
 * indirizzo registrato su Enable Banking), che deve poter rimandare all'app.
 * Il rimando viaggia nello state, cosi il sito non ha bisogno di sessione ne
 * di salvare nulla. Solo schemi dell'app, come per l'accesso: lo state non si
 * presta a mandare il codice a un sito. Il codice da solo comunque non basta:
 * per scambiarlo serve il token dell'app con cui e partito il collegamento.
 */
const APP_REDIRECT = /^(pocketly|exp|exps):\/\/[^\s]*$/i;
const APP_STATE = /^app\.([A-Za-z0-9_-]{1,400})\.([A-Za-z0-9_-]+)$/;

export function isAppRedirect(value: string): boolean {
  return value.length <= 300 && APP_REDIRECT.test(value);
}

export function appBankState(appRedirect: string, random: string): string {
  if (!isAppRedirect(appRedirect)) throw new Error("appRedirect non valido");
  const encoded = btoa(appRedirect).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `app.${encoded}.${random}`;
}

export function bankStateAppRedirect(state: string): string | null {
  const match = APP_STATE.exec(state);
  if (!match) return null;
  try {
    const decoded = atob(match[1]!.replace(/-/g, "+").replace(/_/g, "/"));
    return isAppRedirect(decoded) ? decoded : null;
  } catch {
    return null;
  }
}
