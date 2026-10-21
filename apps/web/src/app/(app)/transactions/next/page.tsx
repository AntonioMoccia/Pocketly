import { redirect } from "next/navigation";
import { requireContext } from "@/lib/session";
import { listTransactions } from "@/data/transactions";

export const dynamic = "force-dynamic";

/**
 * Ingresso della coda guidata: apre la prima uscita da categorizzare. Se non
 * ce ne sono, si torna alla home con "Fatto".
 */
export default async function NextToCategorizePage() {
  await requireContext();
  const pending = await listTransactions({ uncategorized: true, limit: 200 });
  const first = pending.find((row) => row.amount < 0 && !row.transferGroupId && !row.ignored);
  redirect(first ? `/transactions/${first.id}` : "/?done=categorize");
}
