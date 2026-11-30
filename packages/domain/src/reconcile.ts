/**
 * Spunta automatica delle righe di ripartizione (F2.8): una riga e "fatta"
 * quando i soldi sono dove devono essere.
 *
 * - Se la destinazione e lo stesso conto su cui e arrivata l'entrata (il
 *   Principale o un Pocket virtuale) non c'e nessun bonifico da fare.
 * - Altrimenti la riga si chiude quando sul conto di destinazione arriva un
 *   accredito dello stesso importo, entro qualche giorno dall'entrata.
 */
import { addDays, type IsoDate } from "./date";

export type ReconcileAccount = {
  id: string;
  parentId: string | null;
  isDefault: boolean;
  /** Pocket virtuale di un conto collegato: i soldi stanno sul conto. */
  virtual: boolean;
};

export type ReconcileLine = {
  id: string;
  accountId: string;
  plannedCents: number;
  /** Conto da cui partono i soldi, se diverso da quello dell'entrata. */
  sourceAccountId?: string | null;
};

export type ReconcileCredit = { id: string; accountId: string; amountCents: number; date: IsoDate };

export type ReconcileResult = { allocationId: string; transactionId: string | null };

/** Giorni entro cui il bonifico deve arrivare dopo l'entrata. */
const WINDOW_DAYS = 10;

/** Dove stanno davvero i soldi: Principale e Pocket virtuali sono il loro conto. */
export function moneyHome(accountId: string, accounts: Map<string, ReconcileAccount>): string {
  const account = accounts.get(accountId);
  return account?.parentId && (account.isDefault || account.virtual) ? account.parentId : accountId;
}

export function reconcileAllocations(input: {
  income: { accountId: string | null; date: IsoDate };
  accounts: ReconcileAccount[];
  lines: ReconcileLine[];
  credits: ReconcileCredit[];
  usedTransactionIds?: Set<string>;
}): ReconcileResult[] {
  const accounts = new Map(input.accounts.map((account) => [account.id, account]));
  const used = new Set(input.usedTransactionIds ?? []);
  const last = addDays(input.income.date, WINDOW_DAYS);
  const sourceHome = input.income.accountId ? moneyHome(input.income.accountId, accounts) : null;
  const out: ReconcileResult[] = [];

  for (const line of input.lines) {
    if (line.plannedCents <= 0) continue;
    const from = line.sourceAccountId ? moneyHome(line.sourceAccountId, accounts) : sourceHome;
    if (from && moneyHome(line.accountId, accounts) === from) {
      out.push({ allocationId: line.id, transactionId: null });
      continue;
    }
    // Il primo accredito utile in ordine di data: stesso conto, stesso importo.
    const match = input.credits
      .filter(
        (credit) =>
          !used.has(credit.id) &&
          credit.accountId === line.accountId &&
          credit.amountCents === line.plannedCents &&
          credit.date >= input.income.date &&
          credit.date <= last,
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))[0];
    if (match) {
      used.add(match.id);
      out.push({ allocationId: line.id, transactionId: match.id });
    }
  }
  return out;
}

export type IncomeSource = { accountId: string; amountCents: number };

/**
 * Da quale conto partono i soldi di ogni riga, quando l'entrata e fatta di
 * piu accrediti su conti diversi (uno stipendio su BPER e una vendita su
 * Revolut ripartiti insieme).
 *
 * Prima le righe che vanno nella stessa banca da cui arrivano soldi: al piu
 * uno spostamento interno, nessun bonifico. Poi le altre, dalla piu grande, dal conto a cui resta
 * di piu. Ogni scelta si cambia a mano nella ripartizione.
 */
export function assignSources(
  lines: ReconcileLine[],
  sources: IncomeSource[],
  accountList: ReconcileAccount[],
): Map<string, string> {
  const accounts = new Map(accountList.map((account) => [account.id, account]));
  const remaining = new Map<string, number>();
  for (const source of sources) {
    remaining.set(source.accountId, (remaining.get(source.accountId) ?? 0) + source.amountCents);
  }
  const out = new Map<string, string>();
  if (remaining.size === 0) return out;

  // La banca di un conto: un Pocket di Revolut si riempie dal saldo di Revolut
  // con uno spostamento interno, non con un bonifico da un'altra banca.
  const bank = (accountId: string) => accounts.get(accountId)?.parentId ?? accountId;
  const bankOfSource = new Map([...remaining.keys()].map((id) => [bank(id), id]));
  const rest: ReconcileLine[] = [];
  for (const line of lines) {
    const source = bankOfSource.get(bank(line.accountId));
    if (source && line.plannedCents > 0) {
      out.set(line.id, source);
      remaining.set(source, (remaining.get(source) ?? 0) - line.plannedCents);
    } else {
      rest.push(line);
    }
  }
  for (const line of [...rest].sort((a, b) => b.plannedCents - a.plannedCents || a.id.localeCompare(b.id))) {
    const [best] = [...remaining.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (!best) break;
    out.set(line.id, best[0]);
    remaining.set(best[0], best[1] - Math.max(0, line.plannedCents));
  }
  return out;
}
