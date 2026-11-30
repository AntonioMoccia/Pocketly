/**
 * Entrate e ripartizione (F1.7, F1.8): stipendio, fattura, vendita, rimborso.
 *
 * Il wizard tiene lo stato nel database, non nel browser: un'entrata si puo
 * lasciare a meta e riprendere dal telefono. La regola che non si piega e
 * quella di chiusura: "da assegnare" a 0 e ogni riga spuntata.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "@api/db";
import { allocations, envelopes, households, incomeEvents, transactions } from "@api/db/schema";
import { addDays, today } from "@pocketly/domain/date";
import { MATCH_DAYS, uniquePairs } from "@pocketly/domain/matching";
import {
  canClosePayday,
  computeAllocation,
  type AllocationLineInput,
  type AllocationPlan,
} from "@pocketly/domain/allocation";
import { isValidCurrency } from "@pocketly/domain/money";
import { CannotCloseError, DomainError } from "@pocketly/domain/errors";
import type { IncomeKind } from "@pocketly/domain/income";
import { assignSources, reconcileAllocations, type ReconcileAccount } from "@pocketly/domain/reconcile";
import { listAccounts } from "./accounts";
import { saveNetWorthSnapshot } from "./networth";
import { templateLines } from "./templates";
import { accountHomes, mergeManualDuplicates } from "./transactions";

export type IncomeInput = {
  date: string;
  amount: number;
  currency: string;
  kind: IncomeKind;
  /** Conto su cui arriva l'entrata. */
  accountId: string | null;
  templateId: string | null;
  note: string | null;
  /** Movimento importato da cui nasce la ripartizione, se c'e. */
  transactionId?: string | null;
  /** Piu entrate ripartite insieme, anche su conti diversi. */
  transactionIds?: string[];
};

/** Un conto da cui arrivano soldi dell'entrata, con quanto ne arriva. */
export type PaydaySource = { accountId: string; amountCents: number; count: number };

export type PaydayAllocation = {
  id: string;
  label: string;
  kind: "fixed" | "percent" | "remainder";
  envelopeId: string | null;
  plannedCents: number;
  actualCents: number | null;
  done: boolean;
  priority: number;
  percentBps: number;
  percentBasis: "gross" | "remaining";
  /** Conto da cui partono i soldi; null = il conto dell'entrata. */
  sourceAccountId: string | null;
};

export type AllocationSaveLine = AllocationLineInput & { sourceAccountId?: string | null };

export type Payday = {
  id: string;
  date: string;
  amountCents: number;
  currency: string;
  kind: IncomeKind;
  /** Conto su cui e arrivata l'entrata. */
  accountId: string | null;
  templateId: string | null;
  note: string | null;
  closedAt: Date | null;
  createdAt: Date;
  /** Conti da cui arrivano i movimenti legati; piu di uno = entrate accorpate. */
  sources: PaydaySource[];
  allocations: PaydayAllocation[];
  plan: AllocationPlan;
  /** Somma degli importi effettivi dove indicati, altrimenti dei previsti. */
  movedCents: number;
  canClose: boolean;
};

/**
 * Registra un'entrata e, se c'e un modello, ne scrive subito la ripartizione.
 * Le righe diventano dati propri dell'entrata: cambiare il modello domani non
 * riscrive la storia di oggi.
 */
export async function createIncome(
  householdId: string,
  input: IncomeInput,
  userId: string,
): Promise<string> {
  const currency = input.currency.trim().toUpperCase();
  if (!isValidCurrency(currency)) throw new DomainError("invalidCurrency");
  if (!Number.isSafeInteger(input.amount)) throw new DomainError("validation");

  const lines = input.templateId ? await templateLines(input.templateId) : [];
  const plan = computeAllocation(input.amount, lines);
  const transactionIds = [
    ...new Set([input.transactionId, ...(input.transactionIds ?? [])].filter((id): id is string => !!id)),
  ];

  const incomeId = await db.transaction(async (tx) => {
    const [income] = await tx
      .insert(incomeEvents)
      .values({
        householdId,
        date: input.date,
        amount: input.amount,
        currency,
        kind: input.kind,
        accountId: input.accountId,
        templateId: input.templateId,
        note: input.note?.trim() || null,
        createdBy: userId,
      })
      .returning({ id: incomeEvents.id });
    if (!income) throw new DomainError("validation");

    // I movimenti restano legati all'entrata: in lista risultano gia ripartiti.
    if (transactionIds.length > 0) {
      const linked = await tx
        .update(transactions)
        .set({ incomeEventId: income.id })
        .where(
          and(
            inArray(transactions.id, transactionIds),
            eq(transactions.householdId, householdId),
            isNull(transactions.incomeEventId),
          ),
        )
        .returning({ id: transactions.id });
      if (linked.length !== transactionIds.length) throw new DomainError("alreadySplit");
    }

    if (plan.lines.length > 0) {
      await tx.insert(allocations).values(
        plan.lines.map((line, index) => ({
          householdId,
          incomeEventId: income.id,
          label: line.label,
          kind: line.kind,
          envelopeId: line.envelopeId,
          planned: line.plannedCents,
          priority: line.priority === 0 ? index : line.priority,
          percentBps: line.percentBps,
          percentBasis: line.percentBasis,
        })),
      );
    }
    return income.id;
  });

  // Scritta a mano prima che la banca la legga: se l'accredito c'e gia, si
  // lega subito, cosi non torna tra le entrate da ripartire.
  if (transactionIds.length === 0) await linkIncomeCredits(householdId);
  else await fillSources(householdId, incomeId);
  return incomeId;
}

export async function getPayday(householdId: string, incomeId: string): Promise<Payday | null> {
  const [income] = await db
    .select()
    .from(incomeEvents)
    .where(and(eq(incomeEvents.id, incomeId), eq(incomeEvents.householdId, householdId)))
    .limit(1);
  if (!income) return null;

  const rows = await db
    .select()
    .from(allocations)
    .where(eq(allocations.incomeEventId, incomeId))
    .orderBy(asc(allocations.priority), asc(allocations.label));

  const items: PaydayAllocation[] = rows.map((row) => ({
    id: row.id,
    label: row.label,
    kind: row.kind,
    envelopeId: row.envelopeId,
    plannedCents: row.planned,
    actualCents: row.actual,
    done: row.done,
    priority: row.priority,
    percentBps: row.percentBps,
    percentBasis: row.percentBasis,
    sourceAccountId: row.sourceAccountId,
  }));
  const sources = await incomeSources(incomeId);

  // Il piano si ricalcola dalle righe salvate: la riga "resto" resta coerente
  // anche se l'importo dell'entrata viene corretto dopo.
  const plan = computeAllocation(income.amount, items.map(toLineInput));
  const doneMap = Object.fromEntries(items.map((item) => [item.id, item.done]));

  return {
    id: income.id,
    date: income.date,
    amountCents: income.amount,
    currency: income.currency.trim(),
    kind: income.kind,
    accountId: income.accountId,
    templateId: income.templateId,
    note: income.note,
    closedAt: income.closedAt,
    createdAt: income.createdAt,
    sources,
    allocations: items.map((item) => ({
      ...item,
      plannedCents: plan.lines.find((line) => line.id === item.id)?.plannedCents ?? item.plannedCents,
    })),
    plan,
    movedCents: items.reduce(
      (total, item) =>
        total +
        (item.actualCents ??
          plan.lines.find((line) => line.id === item.id)?.plannedCents ??
          item.plannedCents),
      0,
    ),
    canClose: canClosePayday(plan, doneMap),
  };
}

function toLineInput(item: PaydayAllocation): AllocationLineInput {
  return {
    id: item.id,
    label: item.label,
    kind: item.kind,
    envelopeId: item.envelopeId,
    amountCents: item.plannedCents,
    percentBps: item.percentBps,
    percentBasis: item.percentBasis,
    priority: item.priority,
  };
}

/** Entrata aperta piu recente: la dashboard invita a riprenderla. */
export async function openPayday(householdId: string): Promise<Payday | null> {
  const [row] = await db
    .select({ id: incomeEvents.id })
    .from(incomeEvents)
    .where(and(eq(incomeEvents.householdId, householdId), isNull(incomeEvents.closedAt)))
    .orderBy(desc(incomeEvents.date), desc(incomeEvents.createdAt))
    .limit(1);
  return row ? getPayday(householdId, row.id) : null;
}

export async function lastClosedPayday(householdId: string): Promise<Payday | null> {
  const [row] = await db
    .select({ id: incomeEvents.id })
    .from(incomeEvents)
    .where(and(eq(incomeEvents.householdId, householdId), sql`${incomeEvents.closedAt} is not null`))
    .orderBy(desc(incomeEvents.date), desc(incomeEvents.createdAt))
    .limit(1);
  return row ? getPayday(householdId, row.id) : null;
}

export async function latestPayday(householdId: string): Promise<Payday | null> {
  return (await openPayday(householdId)) ?? (await lastClosedPayday(householdId));
}

export async function listIncomes(householdId: string, limit = 24) {
  const rows = await db
    .select({
      id: incomeEvents.id,
      date: incomeEvents.date,
      amount: incomeEvents.amount,
      currency: incomeEvents.currency,
      kind: incomeEvents.kind,
      closedAt: incomeEvents.closedAt,
      note: incomeEvents.note,
      allocated: sql<number>`coalesce(sum(${allocations.planned}), 0)`,
      lineCount: sql<number>`count(${allocations.id})`,
      doneCount: sql<number>`count(${allocations.id}) filter (where ${allocations.done})`,
    })
    .from(incomeEvents)
    .leftJoin(allocations, eq(allocations.incomeEventId, incomeEvents.id))
    .where(eq(incomeEvents.householdId, householdId))
    .groupBy(incomeEvents.id)
    .orderBy(desc(incomeEvents.date), desc(incomeEvents.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    ...row,
    currency: row.currency.trim(),
    allocated: Number(row.allocated),
    lineCount: Number(row.lineCount),
    doneCount: Number(row.doneCount),
  }));
}

export async function updateIncome(
  householdId: string,
  incomeId: string,
  input: Partial<Pick<IncomeInput, "amount" | "date" | "kind" | "accountId" | "note">>,
): Promise<void> {
  const result = await db
    .update(incomeEvents)
    .set({
      ...(input.amount !== undefined ? { amount: input.amount } : {}),
      ...(input.date !== undefined ? { date: input.date } : {}),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
    })
    .where(and(eq(incomeEvents.id, incomeId), eq(incomeEvents.householdId, householdId)))
    .returning({ id: incomeEvents.id });
  if (result.length === 0) throw new DomainError("notFound");
}

/** Sostituisce le righe di ripartizione di un'entrata aperta. */
export async function replaceAllocations(
  householdId: string,
  incomeId: string,
  lines: AllocationSaveLine[],
): Promise<void> {
  const [income] = await db
    .select({ id: incomeEvents.id, amount: incomeEvents.amount, closedAt: incomeEvents.closedAt })
    .from(incomeEvents)
    .where(and(eq(incomeEvents.id, incomeId), eq(incomeEvents.householdId, householdId)))
    .limit(1);
  if (!income) throw new DomainError("notFound");
  if (income.closedAt) throw new DomainError("alreadyClosed");

  const plan = computeAllocation(income.amount, lines);
  // Il conto di partenza si sceglie solo tra quelli da cui arrivano i soldi.
  const sourceIds = new Set((await incomeSources(incomeId)).map((source) => source.accountId));
  const givenSource = new Map(lines.map((line) => [line.id, line.sourceAccountId]));

  await db.transaction(async (tx) => {
    // Le spunte gia date si conservano: si riconoscono dall'id della riga.
    const previous = await tx
      .select({
        id: allocations.id,
        done: allocations.done,
        actual: allocations.actual,
        sourceAccountId: allocations.sourceAccountId,
      })
      .from(allocations)
      .where(eq(allocations.incomeEventId, incomeId));
    const previousById = new Map(previous.map((row) => [row.id, row]));

    await tx.delete(allocations).where(eq(allocations.incomeEventId, incomeId));
    if (plan.lines.length === 0) return;

    await tx.insert(allocations).values(
      plan.lines.map((line, index) => {
        const before = previousById.get(line.id);
        const given = givenSource.get(line.id);
        const source = given !== undefined ? given : (before?.sourceAccountId ?? null);
        return {
          householdId,
          incomeEventId: incomeId,
          label: line.label,
          kind: line.kind,
          envelopeId: line.envelopeId,
          planned: line.plannedCents,
          actual: before?.actual ?? null,
          done: before?.done ?? false,
          priority: line.priority === 0 ? index : line.priority,
          percentBps: line.percentBps,
          percentBasis: line.percentBasis,
          sourceAccountId: source && sourceIds.has(source) ? source : null,
        };
      }),
    );
  });
  await fillSources(householdId, incomeId);
}

/** Da quali conti arrivano i soldi dei movimenti legati all'entrata. */
async function incomeSources(incomeId: string): Promise<PaydaySource[]> {
  const rows = await db
    .select({
      accountId: transactions.accountId,
      amount: sql<number>`sum(${transactions.amount})`,
      count: sql<number>`count(*)`,
    })
    .from(transactions)
    .where(and(eq(transactions.incomeEventId, incomeId), sql`${transactions.amount} > 0`))
    .groupBy(transactions.accountId);
  return rows
    .map((row) => ({ accountId: row.accountId, amountCents: Number(row.amount), count: Number(row.count) }))
    .sort((a, b) => b.amountCents - a.amountCents);
}

function reconcileAccounts(rows: Awaited<ReturnType<typeof listAccounts>>): ReconcileAccount[] {
  return rows.map((account) => ({
    id: account.id,
    parentId: account.parentId,
    isDefault: account.isDefault,
    virtual: account.virtual,
  }));
}

/**
 * Con entrate accorpate da piu conti, ogni riga senza conto di partenza ne
 * riceve uno: prima la stessa banca della destinazione, poi il conto a cui
 * resta di piu. Con un solo conto non serve: si parte da quello dell'entrata.
 */
export async function fillSources(householdId: string, incomeId: string): Promise<void> {
  const sources = await incomeSources(incomeId);
  if (sources.length < 2) return;

  const rows = await db
    .select({
      id: allocations.id,
      planned: allocations.planned,
      sourceAccountId: allocations.sourceAccountId,
      accountId: envelopes.accountId,
    })
    .from(allocations)
    .innerJoin(envelopes, eq(envelopes.id, allocations.envelopeId))
    .where(eq(allocations.incomeEventId, incomeId));
  const missing = rows.filter((row) => !row.sourceAccountId);
  if (missing.length === 0) return;

  // Quello gia assegnato a mano consuma la sua parte del conto.
  const left = sources.map((source) => ({
    accountId: source.accountId,
    amountCents:
      source.amountCents -
      rows
        .filter((row) => row.sourceAccountId === source.accountId)
        .reduce((total, row) => total + row.planned, 0),
  }));
  const accounts = reconcileAccounts(await listAccounts(householdId, { includeArchived: true }));
  const chosen = assignSources(
    missing.map((row) => ({ id: row.id, accountId: row.accountId, plannedCents: row.planned })),
    left,
    accounts,
  );
  for (const [allocationId, accountId] of chosen) {
    await db
      .update(allocations)
      .set({ sourceAccountId: accountId })
      .where(and(eq(allocations.id, allocationId), eq(allocations.householdId, householdId)));
  }
}

export async function setAllocationDone(
  householdId: string,
  allocationId: string,
  done: boolean,
  actualCents?: number | null,
): Promise<void> {
  const result = await db
    .update(allocations)
    .set({
      done,
      doneAt: done ? new Date() : null,
      ...(actualCents !== undefined ? { actual: actualCents } : {}),
    })
    .where(and(eq(allocations.id, allocationId), eq(allocations.householdId, householdId)))
    .returning({ id: allocations.id });
  if (result.length === 0) throw new DomainError("notFound");
}

export async function setAllAllocationsDone(
  householdId: string,
  incomeId: string,
  done: boolean,
): Promise<void> {
  await db
    .update(allocations)
    .set({ done, doneAt: done ? new Date() : null })
    .where(
      and(eq(allocations.incomeEventId, incomeId), eq(allocations.householdId, householdId)),
    );
}

export { CannotCloseError } from "@pocketly/domain/errors";

/**
 * Chiude il giorno di paga. Rifiuta se resta qualcosa da assegnare o se una
 * riga con importo non e spuntata: e il criterio di accettazione del wizard.
 */
export async function closePayday(householdId: string, incomeId: string): Promise<void> {
  const payday = await getPayday(householdId, incomeId);
  if (!payday) throw new DomainError("notFound");
  if (payday.closedAt) return;

  if (payday.plan.unassignedCents !== 0) {
    throw new CannotCloseError("unassigned", { unassignedCents: payday.plan.unassignedCents });
  }
  const pending = payday.allocations.filter((line) => line.plannedCents !== 0 && !line.done).length;
  if (pending > 0) {
    throw new CannotCloseError("not_done", { pendingLines: pending });
  }

  await db
    .update(incomeEvents)
    .set({ closedAt: new Date() })
    .where(and(eq(incomeEvents.id, incomeId), eq(incomeEvents.householdId, householdId)));
}

export async function reopenPayday(householdId: string, incomeId: string): Promise<void> {
  await db
    .update(incomeEvents)
    .set({ closedAt: null })
    .where(and(eq(incomeEvents.id, incomeId), eq(incomeEvents.householdId, householdId)));
}

export async function deleteIncome(householdId: string, incomeId: string): Promise<void> {
  const result = await db
    .delete(incomeEvents)
    .where(and(eq(incomeEvents.id, incomeId), eq(incomeEvents.householdId, householdId)))
    .returning({ id: incomeEvents.id });
  if (result.length === 0) throw new DomainError("notFound");
}

/**
 * Spunta da sola le righe delle ripartizioni aperte (F2.8): quelle che
 * restano sullo stesso conto dell'entrata subito, le altre quando la banca
 * mostra l'accredito. Con `close`, chiude le ripartizioni ormai complete e
 * salva lo snapshot del patrimonio, come la chiusura a mano.
 */
export async function reconcileOpenIncomes(
  householdId: string,
  options: { close?: boolean; incomeId?: string } = { close: true },
): Promise<{ ticked: number; closed: number }> {
  const open = await db
    .select({ id: incomeEvents.id, date: incomeEvents.date, accountId: incomeEvents.accountId })
    .from(incomeEvents)
    .where(
      and(
        eq(incomeEvents.householdId, householdId),
        isNull(incomeEvents.closedAt),
        ...(options.incomeId ? [eq(incomeEvents.id, options.incomeId)] : []),
      ),
    );
  if (open.length === 0) return { ticked: 0, closed: 0 };

  const accounts = reconcileAccounts(await listAccounts(householdId, { includeArchived: true }));

  const pending = await db
    .select({
      id: allocations.id,
      incomeEventId: allocations.incomeEventId,
      planned: allocations.planned,
      accountId: envelopes.accountId,
      sourceAccountId: allocations.sourceAccountId,
    })
    .from(allocations)
    .innerJoin(envelopes, eq(envelopes.id, allocations.envelopeId))
    .where(
      and(
        inArray(
          allocations.incomeEventId,
          open.map((income) => income.id),
        ),
        eq(allocations.done, false),
      ),
    );

  // Accrediti candidati, e quelli gia usati da un'altra riga.
  const earliest = open.reduce((min, income) => (income.date < min ? income.date : min), open[0]!.date);
  const credits = await db
    .select({
      id: transactions.id,
      accountId: transactions.accountId,
      amountCents: transactions.amount,
      date: transactions.bookedDate,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.householdId, householdId),
        gte(transactions.bookedDate, earliest),
        sql`${transactions.amount} > 0`,
        eq(transactions.ignored, false),
      ),
    );
  const usedRows = await db
    .select({ transactionId: allocations.transactionId })
    .from(allocations)
    .where(and(eq(allocations.householdId, householdId), isNotNull(allocations.transactionId)));
  const used = new Set(usedRows.flatMap((row) => (row.transactionId ? [row.transactionId] : [])));

  let ticked = 0;
  const touched = new Set<string>();
  for (const income of open) {
    const results = reconcileAllocations({
      income: { accountId: income.accountId, date: income.date },
      accounts,
      lines: pending
        .filter((line) => line.incomeEventId === income.id)
        .map((line) => ({
          id: line.id,
          accountId: line.accountId,
          plannedCents: line.planned,
          sourceAccountId: line.sourceAccountId,
        })),
      credits,
      usedTransactionIds: used,
    });
    for (const result of results) {
      const credit = result.transactionId ? credits.find((row) => row.id === result.transactionId) : null;
      await db
        .update(allocations)
        .set({
          done: true,
          doneAt: new Date(),
          ...(credit ? { transactionId: credit.id, actual: credit.amountCents } : {}),
        })
        .where(eq(allocations.id, result.allocationId));
      if (credit) used.add(credit.id);
      ticked += 1;
      touched.add(income.id);
    }
  }

  let closed = 0;
  if (options.close !== false) {
    const [household] = await db
      .select({ baseCurrency: households.baseCurrency })
      .from(households)
      .where(eq(households.id, householdId));
    for (const income of open) {
      const payday = await getPayday(householdId, income.id);
      if (!payday || payday.closedAt || !payday.canClose || payday.allocations.length === 0) continue;
      await closePayday(householdId, income.id);
      closed += 1;
    }
    if (closed > 0) await saveNetWorthSnapshot(householdId, household?.baseCurrency.trim() ?? "EUR");
  }
  return { ticked, closed };
}

/** Quanto indietro guardare per legare un'entrata scritta a mano all'accredito. */
const LINK_LOOKBACK_DAYS = 90;

/**
 * Lega le entrate scritte a mano (senza movimento) all'accredito che la banca
 * o un import leggono dopo: stesso conto, stesso importo, date vicine. Senza,
 * lo stesso stipendio tornerebbe tra le entrate da ripartire.
 */
export async function linkIncomeCredits(householdId: string): Promise<number> {
  const since = addDays(today(), -LINK_LOOKBACK_DAYS);
  const open = await db
    .select({ id: incomeEvents.id, accountId: incomeEvents.accountId, date: incomeEvents.date, amount: incomeEvents.amount })
    .from(incomeEvents)
    .where(
      and(
        eq(incomeEvents.householdId, householdId),
        isNotNull(incomeEvents.accountId),
        gte(incomeEvents.date, since),
        sql`not exists (select 1 from ${transactions} where ${transactions.incomeEventId} = ${incomeEvents.id})`,
      ),
    );
  if (open.length === 0) return 0;

  const credits = await db
    .select({ id: transactions.id, accountId: transactions.accountId, date: transactions.bookedDate, amount: transactions.amount })
    .from(transactions)
    .where(
      and(
        eq(transactions.householdId, householdId),
        gt(transactions.amount, 0),
        isNull(transactions.incomeEventId),
        isNull(transactions.transferGroupId),
        eq(transactions.ignored, false),
        ne(transactions.kind, "transfer"),
        gte(transactions.bookedDate, addDays(since, -MATCH_DAYS)),
      ),
    );

  const homes = await accountHomes(householdId);
  const home = (accountId: string) => homes.get(accountId) ?? accountId;
  const pairs = uniquePairs(
    open.map((row) => ({ id: row.id, home: home(row.accountId!), date: row.date, amount: row.amount })),
    credits.map((row) => ({ id: row.id, home: home(row.accountId), date: row.date, amount: row.amount })),
  );

  let linked = 0;
  for (const [incomeId, transactionId] of pairs) {
    const updated = await db
      .update(transactions)
      .set({ incomeEventId: incomeId })
      .where(and(eq(transactions.id, transactionId), isNull(transactions.incomeEventId)))
      .returning({ id: transactions.id });
    linked += updated.length;
  }
  return linked;
}

/**
 * Dopo un import o un sync: le spese e le entrate scritte a mano si fondono
 * con le righe della banca, e le entrate ripartite a mano trovano il loro
 * accredito.
 */
export async function matchManualEntries(householdId: string): Promise<{ merged: number; linked: number }> {
  const merged = await mergeManualDuplicates(householdId);
  const linked = await linkIncomeCredits(householdId);
  return { merged, linked };
}
