/**
 * Budget del mese: totali, gruppi e spostamenti tra Pocket.
 *
 * Funzioni pure sopra le righe di `GET /envelopes?month=`: le usano sia il
 * sito sia l'app, cosi la pagina Budget e il riepilogo in Home mostrano gli
 * stessi numeri ovunque.
 */
import { addMonths, isIsoDate, startOfMonth } from "./date";
import type { EnvelopeState } from "./envelopes";

/** Quello che serve di una busta del mese per il budget. */
export type BudgetEnvelope = Pick<
  EnvelopeState,
  | "id"
  | "name"
  | "kind"
  | "accountId"
  | "archived"
  | "carryOverCents"
  | "assignedCents"
  | "movedInCents"
  | "movedOutCents"
  | "spentCents"
  | "budgetedCents"
  | "availableCents"
  | "overspent"
  | "overspentByCents"
> & {
  /** Il conto principale: quello stesso, o il padre se la busta vive su un Pocket. */
  mainAccountName: string;
  accountCurrency: string;
};

// ---------------------------------------------------------------------------
// Mese
// ---------------------------------------------------------------------------

/**
 * Mese richiesto da `?month=`: accetta `YYYY-MM` o una data intera. Senza un
 * valore valido vale il mese di `fallbackDay` (oggi nel fuso dell'household).
 */
export function parseBudgetMonth(param: string | null | undefined, fallbackDay: string): string {
  const value = (param ?? "").trim();
  if (/^\d{4}-\d{2}$/.test(value) && isIsoDate(`${value}-01`)) return `${value}-01`;
  if (isIsoDate(value)) return startOfMonth(value);
  return startOfMonth(fallbackDay);
}

/** Valore per `?month=`: `YYYY-MM`. */
export function budgetMonthParam(month: string): string {
  return month.slice(0, 7);
}

/** Primo giorno del mese spostato di `delta` mesi. */
export function shiftBudgetMonth(month: string, delta: number): string {
  return startOfMonth(addMonths(startOfMonth(month), delta));
}

// ---------------------------------------------------------------------------
// Totali
// ---------------------------------------------------------------------------

export type BudgetTotals = {
  /** Assegnato nel mese al netto degli spostamenti (entrate + ricevuti - ceduti). */
  assignedCents: number;
  /** Riporto dai mesi precedenti. */
  carryOverCents: number;
  /** Riporto + assegnato: quanto il piano prevede per il mese. */
  budgetedCents: number;
  spentCents: number;
  availableCents: number;
  /** Somma degli sforamenti, come numero positivo. */
  overspentCents: number;
  overspentCount: number;
  envelopeCount: number;
  /** Speso su previsto, tra 0 e 1. */
  usedRatio: number;
  /** Buste in un'altra valuta, lasciate fuori dai totali. */
  excludedCount: number;
};

/**
 * Totali del mese nella valuta indicata. Le buste in altre valute non si
 * sommano: senza un cambio i numeri non si possono mettere insieme.
 */
export function budgetTotals(envelopes: BudgetEnvelope[], currency: string): BudgetTotals {
  const totals: BudgetTotals = {
    assignedCents: 0,
    carryOverCents: 0,
    budgetedCents: 0,
    spentCents: 0,
    availableCents: 0,
    overspentCents: 0,
    overspentCount: 0,
    envelopeCount: 0,
    usedRatio: 0,
    excludedCount: 0,
  };

  for (const envelope of envelopes) {
    if (envelope.archived) continue;
    if (envelope.accountCurrency !== currency) {
      totals.excludedCount += 1;
      continue;
    }
    totals.envelopeCount += 1;
    totals.assignedCents += envelope.assignedCents + envelope.movedInCents - envelope.movedOutCents;
    totals.carryOverCents += envelope.carryOverCents;
    totals.budgetedCents += envelope.budgetedCents;
    totals.spentCents += envelope.spentCents;
    totals.availableCents += envelope.availableCents;
    if (envelope.overspent) {
      totals.overspentCount += 1;
      totals.overspentCents += envelope.overspentByCents;
    }
  }

  totals.usedRatio =
    totals.budgetedCents > 0
      ? Math.min(1, Math.max(0, totals.spentCents / totals.budgetedCents))
      : totals.spentCents > 0
        ? 1
        : 0;
  return totals;
}

/** Speso su previsto di una busta, tra 0 e 1, come la barra del sito. */
export function usedRatio(envelope: Pick<BudgetEnvelope, "spentCents" | "budgetedCents">): number {
  if (envelope.budgetedCents > 0) {
    return Math.min(1, Math.max(0, envelope.spentCents / envelope.budgetedCents));
  }
  return envelope.spentCents > 0 ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Ordine e gruppi
// ---------------------------------------------------------------------------

/**
 * Prima le buste sforate (lo sforamento piu grande in cima), poi le altre
 * nell'ordine in cui arrivano dall'API.
 */
export function sortForBudget<T extends BudgetEnvelope>(envelopes: T[]): T[] {
  return envelopes
    .map((envelope, index) => ({ envelope, index }))
    .sort((a, b) => {
      if (a.envelope.overspent !== b.envelope.overspent) return a.envelope.overspent ? -1 : 1;
      if (a.envelope.overspent && b.envelope.overspentByCents !== a.envelope.overspentByCents) {
        return b.envelope.overspentByCents - a.envelope.overspentByCents;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.envelope);
}

/** Buste sforate, dallo sforamento piu grande. */
export function overspentEnvelopes<T extends BudgetEnvelope>(envelopes: T[]): T[] {
  return sortForBudget(envelopes.filter((envelope) => envelope.overspent && !envelope.archived));
}

export type BudgetGroup<T extends BudgetEnvelope> = {
  key: string;
  /** "account": Pocket reali di un conto principale; "virtual": buste virtuali. */
  kind: "account" | "virtual";
  /** Nome del conto principale; null per il gruppo delle virtuali. */
  name: string | null;
  envelopes: T[];
  overspentCount: number;
  /** Disponibile del gruppo nella valuta delle sue buste (la prima). */
  availableCents: number;
  currency: string;
};

/**
 * Buste raggruppate per conto principale, con le virtuali in un gruppo a
 * parte in fondo. I gruppi con sforamenti salgono in cima, poi l'ordine
 * dell'API; dentro ogni gruppo le sforate vengono prima.
 */
export function groupBudget<T extends BudgetEnvelope>(envelopes: T[]): BudgetGroup<T>[] {
  const groups = new Map<string, BudgetGroup<T>>();
  const order: string[] = [];

  for (const envelope of envelopes) {
    if (envelope.archived) continue;
    const key = envelope.kind === "virtual" ? "virtual" : `account:${envelope.mainAccountName}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        kind: envelope.kind === "virtual" ? "virtual" : "account",
        name: envelope.kind === "virtual" ? null : envelope.mainAccountName,
        envelopes: [],
        overspentCount: 0,
        availableCents: 0,
        currency: envelope.accountCurrency,
      };
      groups.set(key, group);
      order.push(key);
    }
    group.envelopes.push(envelope);
    if (envelope.overspent) group.overspentCount += 1;
    if (envelope.accountCurrency === group.currency) group.availableCents += envelope.availableCents;
  }

  const list = order.map((key, index) => ({ group: groups.get(key)!, index }));
  list.sort((a, b) => {
    const aVirtual = a.group.kind === "virtual";
    const bVirtual = b.group.kind === "virtual";
    if (aVirtual !== bVirtual) return aVirtual ? 1 : -1;
    const aOver = a.group.overspentCount > 0;
    const bOver = b.group.overspentCount > 0;
    if (aOver !== bOver) return aOver ? -1 : 1;
    return a.index - b.index;
  });

  return list.map(({ group }) => ({ ...group, envelopes: sortForBudget(group.envelopes) }));
}

// ---------------------------------------------------------------------------
// Entrate non assegnate
// ---------------------------------------------------------------------------

export type IncomeLike = {
  date: string;
  amount: number;
  currency: string;
  /** Somma delle righe di ripartizione dell'entrata. */
  allocated: number;
};

/**
 * Entrate del mese e quanto resta ancora da assegnare (dati di
 * `GET /payday/incomes`). Solo le entrate nella valuta indicata.
 */
export function unassignedIncome(
  incomes: IncomeLike[],
  month: string,
  currency: string,
): { incomeCents: number; unassignedCents: number; count: number } {
  const key = startOfMonth(month);
  let incomeCents = 0;
  let unassignedCents = 0;
  let count = 0;
  for (const income of incomes) {
    if (startOfMonth(income.date) !== key) continue;
    if (income.currency.trim() !== currency) continue;
    count += 1;
    incomeCents += income.amount;
    unassignedCents += Math.max(0, income.amount - income.allocated);
  }
  return { incomeCents, unassignedCents, count };
}

// ---------------------------------------------------------------------------
// Spostamenti
// ---------------------------------------------------------------------------

/** Buste da cui si puo spostare: attive e con disponibile positivo. */
export function moveSources<T extends BudgetEnvelope>(envelopes: T[]): T[] {
  return envelopes.filter((envelope) => !envelope.archived && envelope.availableCents > 0);
}

/**
 * Buste che possono ricevere da `fromId`: attive, diverse dalla fonte e
 * nella stessa valuta (lo spostamento non fa cambi).
 */
export function moveTargets<T extends BudgetEnvelope>(envelopes: T[], fromId: string): T[] {
  const from = envelopes.find((envelope) => envelope.id === fromId);
  if (!from) return [];
  return envelopes.filter(
    (envelope) =>
      !envelope.archived &&
      envelope.id !== from.id &&
      envelope.accountCurrency === from.accountCurrency,
  );
}

export type MovePreview = {
  fromBeforeCents: number;
  fromAfterCents: number;
  toBeforeCents: number;
  toAfterCents: number;
  /** Le due buste stanno su conti diversi: nasce un giroconto da fare. */
  needsTransfer: boolean;
};

/** Cosa cambia nelle due buste spostando `amountCents`, come il pannello "Copri". */
export function previewMove(
  from: Pick<BudgetEnvelope, "availableCents" | "accountId">,
  to: Pick<BudgetEnvelope, "availableCents" | "accountId">,
  amountCents: number,
): MovePreview {
  const amount = Math.max(0, amountCents);
  return {
    fromBeforeCents: from.availableCents,
    fromAfterCents: from.availableCents - amount,
    toBeforeCents: to.availableCents,
    toAfterCents: to.availableCents + amount,
    needsTransfer: from.accountId !== to.accountId,
  };
}
