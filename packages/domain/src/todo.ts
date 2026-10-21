/**
 * La lista "Da fare" della home: solo le prossime azioni, dalla piu urgente.
 * Funzione pura: i dati li raccoglie l'API, qui si decide l'ordine.
 */
import type { IsoDate } from "./date";

export type TodoInput = {
  consents: { connectionId: string; bank: string; status: "expiring" | "expired"; days: number }[];
  incomesToSplit: {
    transactionId: string;
    description: string;
    amountCents: number;
    currency: string;
    date: IsoDate;
  }[];
  openSplits: { incomeId: string; pendingLines: number; unassignedCents: number; currency: string }[];
  overspent: { envelopeId: string; name: string; availableCents: number }[];
  uncategorized: number;
  transferTodos: number;
  /** Saldi scritti a mano non aggiornati da tempo. */
  staleManual: number;
};

export type TodoItem =
  | ({ type: "consent" } & TodoInput["consents"][number])
  | ({ type: "income" } & TodoInput["incomesToSplit"][number])
  | ({ type: "split" } & TodoInput["openSplits"][number])
  | ({ type: "overspent" } & TodoInput["overspent"][number])
  | { type: "categorize"; count: number }
  | { type: "transfers"; count: number }
  | { type: "balances"; count: number };

export function buildTodoList(input: TodoInput): TodoItem[] {
  const items: TodoItem[] = [];
  // Un consenso scaduto blocca gli aggiornamenti: prima di tutto.
  for (const consent of [...input.consents].sort(
    (a, b) => Number(a.status !== "expired") - Number(b.status !== "expired") || a.days - b.days,
  )) {
    items.push({ type: "consent", ...consent });
  }
  for (const income of [...input.incomesToSplit].sort((a, b) => b.date.localeCompare(a.date))) {
    items.push({ type: "income", ...income });
  }
  for (const split of input.openSplits) items.push({ type: "split", ...split });
  for (const pocket of [...input.overspent].sort((a, b) => a.availableCents - b.availableCents)) {
    items.push({ type: "overspent", ...pocket });
  }
  if (input.uncategorized > 0) items.push({ type: "categorize", count: input.uncategorized });
  if (input.transferTodos > 0) items.push({ type: "transfers", count: input.transferTodos });
  if (input.staleManual > 0) items.push({ type: "balances", count: input.staleManual });
  return items;
}
