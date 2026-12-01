/**
 * Sincronizzazione dei conti collegati (fase 2): saldi e movimenti dalla
 * banca, poi giroconti e regole come dopo un import CSV.
 *
 * Il job gira ogni 6 ore senza l'utente: molte banche ne ammettono 4 al
 * giorno, e dopo un 429 si aspetta. "Aggiorna ora" passa gli header PSU e
 * non consuma quel limite.
 */
import { and, desc, eq, inArray, isNull, lt, lte, max, or, sql } from "drizzle-orm";
import { db } from "@api/db";
import { accounts, balanceSnapshots, bankAccounts, bankConnections, envelopes, households, transactions } from "@api/db/schema";
import { type BankProvider, BankProviderError, type PsuContext } from "@api/bank";
import { mapBankTransactions, pickBalance, syncWindow } from "@pocketly/domain/bank";
import { addDays, today } from "@pocketly/domain/date";
import { listAccounts } from "./accounts";
import { saveBalances } from "./balances";
import { totalsByEnvelope } from "./envelopes";
import { linkIncomeCredits, reconcileOpenIncomes } from "./payday";
import { applyRulesToPending, detectTransfers, mergeManualDuplicates } from "./transactions";
import { requireProvider } from "./bank";

export type SyncOutcome = "ok" | "rate_limited" | "expired" | "error" | "skipped";

export type SyncReport = {
  connectionId: string;
  outcome: SyncOutcome;
  accounts: { bankAccountId: string; imported: number; balanceSaved: boolean }[];
};

const RATE_LIMIT_WAIT_SECONDS = 6 * 3600;
/** Margine sull'attesa dopo un 429: il giro del job successivo non va perso. */
const RATE_LIMIT_MARGIN_SECONDS = 10 * 60;
/** Pausa minima tra due sync della stessa connessione (anche manuali). */
const SYNC_COOLDOWN_MS = 60 * 1000;

export async function syncConnection(
  connectionId: string,
  options: { psu?: PsuContext; provider?: BankProvider; householdId?: string } = {},
): Promise<SyncReport> {
  const report: SyncReport = { connectionId, outcome: "skipped", accounts: [] };

  const [connection] = await db
    .select()
    .from(bankConnections)
    .where(
      and(
        eq(bankConnections.id, connectionId),
        ...(options.householdId ? [eq(bankConnections.householdId, options.householdId)] : []),
      ),
    );
  if (!connection || connection.status !== "active" || !connection.sessionRefEnc) return report;

  if (connection.consentValidUntil && connection.consentValidUntil.getTime() <= Date.now()) {
    await db
      .update(bankConnections)
      .set({ status: "expired" })
      .where(eq(bankConnections.id, connection.id));
    return { ...report, outcome: "expired" };
  }

  // Dopo un limite della banca si aspetta; con l'utente presente si puo.
  if (!options.psu && connection.nextSyncAfter && connection.nextSyncAfter.getTime() > Date.now()) {
    return report;
  }

  // Blocco atomico: un sync alla volta per connessione, e non piu di uno al
  // minuto. Difende la quota della banca da clic ripetuti o richieste in
  // parallelo con il job.
  const claimed = await db
    .update(bankConnections)
    .set({ syncStartedAt: new Date() })
    .where(
      and(
        eq(bankConnections.id, connection.id),
        or(
          isNull(bankConnections.syncStartedAt),
          lt(bankConnections.syncStartedAt, new Date(Date.now() - SYNC_COOLDOWN_MS)),
        ),
      ),
    )
    .returning({ id: bankConnections.id });
  if (claimed.length === 0) return report;

  const provider = requireProvider(options.provider);
  const fetchOptions = { psu: options.psu, requiredPsuHeaders: connection.psuHeaders };
  // I Pocket prima dei conti principali: il saldo di un principale si
  // calcola al netto dei suoi Pocket, che cosi sono gia aggiornati.
  const linked = await db
    .select({ bankAccount: bankAccounts, parentId: accounts.parentId })
    .from(bankAccounts)
    .leftJoin(accounts, eq(accounts.id, bankAccounts.accountId))
    .where(eq(bankAccounts.connectionId, connection.id))
    .then((rows) =>
      rows
        .sort((a, b) => Number(b.parentId !== null) - Number(a.parentId !== null))
        .map((row) => row.bankAccount),
    );

  const [household] = await db
    .select({ baseCurrency: households.baseCurrency, timezone: households.timezone })
    .from(households)
    .where(eq(households.id, connection.householdId));
  const baseCurrency = household?.baseCurrency.trim() ?? "EUR";
  const day = today(household?.timezone ?? undefined);

  let failedAccounts = 0;
  try {
    for (const bankAccount of linked) {
      if (!bankAccount.accountId) continue;
      try {
        report.accounts.push(
          await syncBankAccount(connection.householdId, bankAccount, {
            provider,
            fetchOptions,
            baseCurrency,
            userId: connection.createdBy,
            day,
          }),
        );
      } catch (error) {
        // Limite e consenso valgono per tutta la connessione: ci si ferma.
        if (
          error instanceof BankProviderError &&
          (error.code === "rate_limited" || error.code === "consent_expired")
        ) {
          throw error;
        }
        // Un conto in errore (chiuso, non accessibile) non blocca gli altri.
        failedAccounts += 1;
        logSyncError(connection.id, error);
      }
    }
  } catch (error) {
    const code = error instanceof BankProviderError ? error.code : "upstream";
    if (code === "rate_limited") {
      const wait =
        ((error as BankProviderError).retryAfterSeconds ?? RATE_LIMIT_WAIT_SECONDS) -
        RATE_LIMIT_MARGIN_SECONDS;
      await db
        .update(bankConnections)
        .set({ nextSyncAfter: new Date(Date.now() + wait * 1000), lastError: "rate_limited" })
        .where(eq(bankConnections.id, connection.id));
      report.outcome = "rate_limited";
    } else if (code === "consent_expired") {
      await db
        .update(bankConnections)
        .set({ status: "expired", lastError: "consent_expired" })
        .where(eq(bankConnections.id, connection.id));
      report.outcome = "expired";
    } else {
      logSyncError(connection.id, error);
      await db
        .update(bankConnections)
        .set({ lastError: code })
        .where(eq(bankConnections.id, connection.id));
      report.outcome = "error";
    }
    // Quello che e entrato prima dell'errore si categorizza comunque.
    if (report.accounts.some((account) => account.imported > 0)) {
      await afterImport(connection.householdId);
    }
    return report;
  }

  await db
    .update(bankConnections)
    .set({
      lastSyncAt: new Date(),
      nextSyncAfter: null,
      lastError: failedAccounts > 0 ? "account_failed" : null,
    })
    .where(eq(bankConnections.id, connection.id));
  if (report.accounts.some((account) => account.imported > 0)) {
    await afterImport(connection.householdId);
  }
  return { ...report, outcome: failedAccounts > 0 ? "error" : "ok" };
}

/**
 * Errori del provider: solo codice e stato HTTP. Errori nostri (database,
 * bug): nome e stack, perche si possano correggere. Mai dati della banca.
 */
function logSyncError(connectionId: string, error: unknown): void {
  if (error instanceof BankProviderError) {
    console.warn(`[bank-sync] connessione ${connectionId}: ${error.code} (${error.message})`);
  } else {
    console.error(`[bank-sync] connessione ${connectionId}:`, error instanceof Error ? error.stack : error);
  }
}

async function afterImport(householdId: string): Promise<void> {
  // Prima si fondono le righe scritte a mano con quelle appena lette; le
  // entrate ripartite a mano trovano l'accredito dopo i giroconti, cosi un
  // giroconto non passa per uno stipendio.
  await mergeManualDuplicates(householdId);
  await detectTransfers(householdId);
  await applyRulesToPending(householdId);
  await linkIncomeCredits(householdId);
  // I bonifici della ripartizione arrivati in banca si spuntano da soli.
  await reconcileOpenIncomes(householdId);
}

async function syncBankAccount(
  householdId: string,
  bankAccount: typeof bankAccounts.$inferSelect,
  context: {
    provider: BankProvider;
    fetchOptions: { psu?: PsuContext; requiredPsuHeaders: string[] };
    baseCurrency: string;
    userId: string | null;
    day: string;
  },
): Promise<SyncReport["accounts"][number]> {
  const accountId = bankAccount.accountId!;
  const currency = bankAccount.currency.trim();
  const day = context.day;

  // Saldo. Un Pocket lo riceve direttamente; un conto principale lo scrive
  // sul suo Pocket di default, al netto degli altri Pocket, cosi il totale
  // del conto coincide con quello della banca.
  let balanceSaved = false;
  const balance = pickBalance(
    await context.provider.fetchBalances(bankAccount.providerAccountUid, context.fetchOptions),
  );
  if (balance && balance.currency === currency) {
    const all = await listAccounts(householdId);
    const target = all.find((account) => account.id === accountId);
    let update: { accountId: string; amount: number } | null = null;
    const updates: { accountId: string; amount: number }[] = [];
    if (target?.parentId) {
      update = { accountId, amount: balance.amountCents };
    } else {
      const family = all.filter((account) => account.parentId === accountId);
      const defaultPocket = family.find((account) => account.isDefault);
      if (defaultPocket) {
        // I Pocket collegati alla banca sono conti separati anche li (Revolut):
        // il saldo del conto li esclude gia. Gli altri sono Pocket virtuali,
        // divisioni che esistono solo in Pocketly: il loro saldo si calcola
        // dai movimenti assegnati, e il Principale e quello che resta.
        const linkedIds = await bankLinkedIds(family.map((account) => account.id));
        const virtual = family.filter((account) => !account.isDefault && !linkedIds.has(account.id));
        const computed = await virtualPocketBalances(householdId, virtual.map((account) => account.id), day);
        const others = [...computed.values()].reduce((total, row) => total + row.amount, 0);
        // Un saldo scritto a mano oggi e il punto di partenza: non si sovrascrive.
        updates.push(
          ...[...computed]
            .filter(([, row]) => row.baselineDate !== day)
            .map(([id, row]) => ({ accountId: id, amount: row.amount })),
        );
        update = { accountId: defaultPocket.id, amount: balance.amountCents - others };
      }
    }
    if (update) {
      const result = await saveBalances(householdId, day, [...updates, update], {
        userId: context.userId,
        baseCurrency: context.baseCurrency,
        source: "bank",
      });
      balanceSaved = result.saved > 0;
    }
  }

  // Movimenti: dal giorno giusto, poi deduplica dall'indice unico.
  const [existing] = await db
    .select({ last: max(transactions.bookedDate) })
    .from(transactions)
    .where(and(eq(transactions.accountId, accountId), lte(transactions.bookedDate, day)));
  const window = syncWindow({
    lastSyncedDate: bankAccount.lastTransactionDate,
    lastExistingDate: existing?.last ?? null,
    today: day,
  });
  const mapped = mapBankTransactions(
    await context.provider.fetchTransactions(
      bankAccount.providerAccountUid,
      window,
      context.fetchOptions,
    ),
  ).filter((row) => row.currency === currency && row.bookedDate >= window.dateFrom);

  let imported = 0;
  for (let start = 0; start < mapped.length; start += 500) {
    const inserted = await db
      .insert(transactions)
      .values(
        mapped.slice(start, start + 500).map((row) => ({
          householdId,
          accountId,
          bookedDate: row.bookedDate,
          amount: row.amountCents,
          currency: row.currency,
          description: row.description,
          counterparty: row.counterparty,
          providerRef: row.providerRef,
          kind: row.kind,
        })),
      )
      // Un movimento gia importato senza testo ("—") prende quello nuovo, se
      // ora la banca ne da uno; tutto il resto non si tocca.
      .onConflictDoUpdate({
        target: [transactions.accountId, transactions.providerRef],
        set: { description: sql`excluded.description` },
        setWhere: sql`${transactions.description} = '—' and excluded.description <> '—'`,
      })
      .returning({ id: transactions.id, fresh: sql<boolean>`xmax = 0` });
    imported += inserted.filter((row) => row.fresh).length;
  }

  const lastDate = mapped.reduce<string | null>(
    (latest, row) => (latest === null || row.bookedDate > latest ? row.bookedDate : latest),
    bankAccount.lastTransactionDate,
  );
  await db
    .update(bankAccounts)
    .set({ lastSyncedAt: new Date(), lastTransactionDate: lastDate ?? day })
    .where(eq(bankAccounts.id, bankAccount.id));

  return { bankAccountId: bankAccount.id, imported, balanceSaved };
}

/**
 * Saldo dei Pocket virtuali: il punto di partenza e l'ultimo saldo scritto a
 * mano o da CSV; da li si aggiungono le ripartizioni e gli spostamenti verso
 * il Pocket e si tolgono le spese assegnate alla sua busta. I saldi scritti
 * dal sync (fonte "bank") non contano come partenza: si ricalcolano ogni volta.
 */
async function virtualPocketBalances(
  householdId: string,
  pocketIds: string[],
  day: string,
): Promise<Map<string, { amount: number; baselineDate: string | null }>> {
  const out = new Map<string, { amount: number; baselineDate: string | null }>();
  if (pocketIds.length === 0) return out;

  const pocketEnvelopes = await db
    .select({ id: envelopes.id, accountId: envelopes.accountId })
    .from(envelopes)
    .where(and(inArray(envelopes.accountId, pocketIds), eq(envelopes.kind, "real")));
  const envelopeOf = new Map(pocketEnvelopes.map((row) => [row.accountId, row.id]));

  for (const pocketId of pocketIds) {
    const [baseline] = await db
      .select({ date: balanceSnapshots.date, amount: balanceSnapshots.amount })
      .from(balanceSnapshots)
      .where(
        and(
          eq(balanceSnapshots.accountId, pocketId),
          inArray(balanceSnapshots.source, ["manual", "csv"]),
          lte(balanceSnapshots.date, day),
        ),
      )
      .orderBy(desc(balanceSnapshots.date), desc(balanceSnapshots.createdAt))
      .limit(1);
    let amount = baseline?.amount ?? 0;
    const envelopeId = envelopeOf.get(pocketId);
    if (envelopeId) {
      const totals = (
        await totalsByEnvelope(householdId, {
          from: baseline ? addDays(baseline.date, 1) : undefined,
          to: day,
        })
      ).get(envelopeId);
      if (totals) amount += totals.assigned + totals.movedIn - totals.movedOut - totals.spent;
    }
    out.set(pocketId, { amount, baselineDate: baseline?.date ?? null });
  }
  return out;
}

/** Conti di Pocketly, tra quelli dati, che ricevono il saldo da una banca. */
async function bankLinkedIds(accountIds: string[]): Promise<Set<string>> {
  if (accountIds.length === 0) return new Set();
  const rows = await db
    .select({ accountId: bankAccounts.accountId })
    .from(bankAccounts)
    .innerJoin(bankConnections, eq(bankConnections.id, bankAccounts.connectionId))
    .where(
      and(
        inArray(bankAccounts.accountId, accountIds),
        inArray(bankConnections.status, ["active", "expired", "error"]),
      ),
    );
  return new Set(rows.flatMap((row) => (row.accountId ? [row.accountId] : [])));
}

/** Giro del job: tutte le connessioni attive che non sono in attesa. */
/** Intervallo minimo tra due aggiornamenti automatici della stessa banca. */
const AUTO_SYNC_INTERVAL_MS = (6 * 60 - 15) * 60_000;

export async function syncAllDue(provider?: BankProvider): Promise<SyncReport[]> {
  const due = await db
    .select({ id: bankConnections.id })
    .from(bankConnections)
    .where(
      and(
        eq(bankConnections.status, "active"),
        or(isNull(bankConnections.nextSyncAfter), lte(bankConnections.nextSyncAfter, new Date())),
        // Il job gira ogni ora per recuperare i turni persi (computer in
        // stop), ma ogni banca si interroga al massimo ogni ~6 ore: le banche
        // ammettono quattro accessi al giorno senza l'utente presente.
        or(
          isNull(bankConnections.lastSyncAt),
          lte(bankConnections.lastSyncAt, new Date(Date.now() - AUTO_SYNC_INTERVAL_MS)),
        ),
      ),
    );
  const reports: SyncReport[] = [];
  for (const row of due) {
    // Una connessione che esplode non ferma le altre.
    try {
      reports.push(await syncConnection(row.id, { provider }));
    } catch (error) {
      logSyncError(row.id, error);
      reports.push({ connectionId: row.id, outcome: "error", accounts: [] });
    }
  }
  return reports;
}

/** Conti di Pocketly collegati a una banca attiva: in UI mostrano l'origine. */
export async function linkedAccountIds(householdId: string): Promise<string[]> {
  const rows = await db
    .select({ accountId: bankAccounts.accountId })
    .from(bankAccounts)
    .innerJoin(bankConnections, eq(bankConnections.id, bankAccounts.connectionId))
    .where(
      and(
        eq(bankAccounts.householdId, householdId),
        inArray(bankConnections.status, ["active", "expired", "error"]),
      ),
    );
  return rows.flatMap((row) => (row.accountId ? [row.accountId] : []));
}

