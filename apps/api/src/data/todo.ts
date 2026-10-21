/**
 * La lista "Da fare" della home: raccoglie dai vari moduli solo quello che
 * chiede un'azione, e lascia al dominio l'ordine.
 */
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { db } from "@api/db";
import { categories, incomeEvents, transactions } from "@api/db/schema";
import { buildTodoList, type TodoItem } from "@pocketly/domain/todo";
import { addDays, daysBetween, today } from "@pocketly/domain/date";
import { guessIncomeKind } from "@pocketly/domain/income";
import { listAccounts } from "./accounts";
import { listConnections } from "./bank";
import { listEnvelopes } from "./envelopes";
import { getPayday } from "./payday";
import { listTransferTodos, uncategorizedCount } from "./transactions";

/** Entrate da proporre per la ripartizione: le ultime settimane. */
const INCOME_LOOKBACK_DAYS = 45;
/** Saldi scritti a mano piu vecchi di cosi vanno aggiornati. */
const STALE_DAYS = 35;

export async function todoList(householdId: string): Promise<TodoItem[]> {
  const day = today();

  const [connections, envelopes, uncategorized, transferTodos, accounts, openIncomes, incomeRows] =
    await Promise.all([
      listConnections(householdId),
      listEnvelopes(householdId),
      uncategorizedCount(householdId),
      listTransferTodos(householdId),
      listAccounts(householdId),
      db
        .select({ id: incomeEvents.id })
        .from(incomeEvents)
        .where(and(eq(incomeEvents.householdId, householdId), isNull(incomeEvents.closedAt))),
      // Entrate arrivate in banca e non ancora ripartite. Restano fuori i
      // giroconti, le righe ignorate e i rimborsi di una spesa.
      db
        .select({
          id: transactions.id,
          description: transactions.description,
          counterparty: transactions.counterparty,
          amount: transactions.amount,
          currency: transactions.currency,
          date: transactions.bookedDate,
          categoryKind: categories.kind,
          categoryName: categories.name,
        })
        .from(transactions)
        .leftJoin(categories, eq(categories.id, transactions.categoryId))
        .where(
          and(
            eq(transactions.householdId, householdId),
            sql`${transactions.amount} > 0`,
            isNull(transactions.transferGroupId),
            isNull(transactions.incomeEventId),
            eq(transactions.ignored, false),
            sql`${transactions.kind} <> 'transfer'`,
            gte(transactions.bookedDate, addDays(day, -INCOME_LOOKBACK_DAYS)),
          ),
        ),
    ]);

  // Un'entrata si propone se la categoria e di entrata, oppure, se non e
  // ancora categorizzata, se il testo dice stipendio, fattura o vendita.
  // I rimborsi (un amico che restituisce dei soldi) non si ripartiscono come
  // uno stipendio: restano nei movimenti, e da li si possono ripartire.
  const incomesToSplit = incomeRows
    .filter((row) => {
      const text = `${row.description} ${row.counterparty ?? ""}`;
      if (guessIncomeKind(row.categoryName) === "refund" || guessIncomeKind(text) === "refund") return false;
      return (
        row.categoryKind === "income" || (row.categoryKind === null && guessIncomeKind(text) !== "other")
      );
    })
    .map((row) => ({
      transactionId: row.id,
      description: row.description,
      amountCents: row.amount,
      currency: row.currency.trim(),
      date: row.date,
    }));

  const openSplits = [];
  for (const income of openIncomes) {
    const payday = await getPayday(householdId, income.id);
    if (!payday) continue;
    const pendingLines = payday.allocations.filter((line) => line.plannedCents !== 0 && !line.done).length;
    openSplits.push({
      incomeId: payday.id,
      pendingLines,
      unassignedCents: payday.plan.unassignedCents,
      currency: payday.currency,
    });
  }

  // Saldi manuali vecchi: non i conti che si aggiornano dalla banca.
  const linked = new Set(
    connections.flatMap((connection) =>
      connection.accounts.flatMap((bankAccount) => (bankAccount.accountId ? [bankAccount.accountId] : [])),
    ),
  );
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const staleManual = accounts.filter((account) => {
    if (!account.parentId || account.virtual || linked.has(account.id)) return false;
    const parentLinked = linked.has(account.parentId);
    if (account.isDefault && parentLinked) return false;
    if (byId.get(account.parentId)?.archived) return false;
    return !account.balanceDate || daysBetween(account.balanceDate, day) > STALE_DAYS;
  }).length;

  return buildTodoList({
    consents: connections
      .filter((connection) => connection.consent !== "ok")
      .map((connection) => ({
        connectionId: connection.id,
        bank: connection.aspspName,
        status: connection.consent === "expired" ? ("expired" as const) : ("expiring" as const),
        days: connection.consentValidUntil
          ? Math.max(0, Math.ceil((connection.consentValidUntil.getTime() - Date.now()) / 86_400_000))
          : 0,
      })),
    incomesToSplit,
    openSplits,
    overspent: envelopes
      .filter((envelope) => envelope.overspent)
      .map((envelope) => ({ envelopeId: envelope.id, name: envelope.name, availableCents: envelope.availableCents })),
    uncategorized,
    transferTodos: transferTodos.length,
    staleManual,
  });
}
