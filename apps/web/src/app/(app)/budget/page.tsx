import { redirect } from "next/navigation";

/**
 * Il budget vive nella pagina dei Pocket: ogni Pocket mostra il suo mese
 * accanto al saldo. Qui resta solo il rimando, per i link e i preferiti.
 */
export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  redirect(month ? `/accounts?month=${encodeURIComponent(month)}` : "/accounts");
}
