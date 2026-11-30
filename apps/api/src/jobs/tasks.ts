/**
 * Il lavoro dei job pianificati, separato da chi lo pianifica.
 *
 * Nel self-hosted lo lancia pg-boss dentro il processo dell'API (jobs.ts);
 * su Vercel, dove non c'e un processo sempre acceso, lo lanciano i Cron Job
 * chiamando /api/v1/cron/:job (CronController). Il codice e lo stesso.
 */
import { db } from "@api/db";
import { households } from "@api/db/schema";
import { refreshRates } from "@api/data/fx";
import { saveNetWorthSnapshot } from "@api/data/networth";
import { detectTransfers, mergeManualDuplicates, settleTransferTodos } from "@api/data/transactions";
import { linkIncomeCredits, reconcileOpenIncomes } from "@api/data/payday";
import { closePreviousMonthAll } from "@api/data/envelopes";
import { markExpiredConnections, purgeStalePending, retryPendingRevocations } from "@api/data/bank";
import { syncAllDue } from "@api/data/bank-sync";
import { isBankEnabled } from "@api/bank";

export const TASK_NAMES = ["fx", "snapshot", "transfers", "bank-sync", "month-close"] as const;
export type TaskName = (typeof TASK_NAMES)[number];

export function isTaskName(value: string): value is TaskName {
  return (TASK_NAMES as readonly string[]).includes(value);
}

/** Ogni job restituisce una riga di riepilogo, la stessa che finisce nei log. */
export const TASKS: Record<TaskName, () => Promise<string>> = {
  async fx() {
    const result = await refreshRates();
    return `tassi: ${result.written} righe, ultimo giorno ${result.latestDate ?? "n/d"}`;
  },

  async snapshot() {
    const rows = await db
      .select({ id: households.id, baseCurrency: households.baseCurrency })
      .from(households);
    for (const row of rows) {
      await saveNetWorthSnapshot(row.id, row.baseCurrency.trim());
    }
    return `snapshot salvati per ${rows.length} household`;
  },

  async transfers() {
    const rows = await db.select({ id: households.id }).from(households);
    let matched = 0;
    for (const row of rows) {
      await mergeManualDuplicates(row.id);
      matched += await detectTransfers(row.id);
      await settleTransferTodos(row.id);
      await linkIncomeCredits(row.id);
      await reconcileOpenIncomes(row.id);
    }
    return `${matched} giroconti abbinati`;
  },

  async "bank-sync"() {
    await purgeStalePending();
    const expired = await markExpiredConnections();
    if (!isBankEnabled()) return `banche: collegamento non configurato, ${expired} consensi scaduti`;
    await retryPendingRevocations();
    const reports = await syncAllDue();
    const imported = reports
      .flatMap((report) => report.accounts)
      .reduce((total, account) => total + account.imported, 0);
    return `banche: ${reports.length} connessioni, ${imported} movimenti, ${expired} consensi scaduti`;
  },

  async "month-close"() {
    const results = await closePreviousMonthAll();
    const closed = results.filter((row) => !row.result.alreadyClosed).length;
    return `mese chiuso per ${closed} household`;
  },
};

export async function runTask(name: TaskName): Promise<string> {
  const summary = await TASKS[name]();
  console.log(`[jobs] ${summary}`);
  return summary;
}
