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

export type ReconcileLine = { id: string; accountId: string; plannedCents: number };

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
    if (sourceHome && moneyHome(line.accountId, accounts) === sourceHome) {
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
