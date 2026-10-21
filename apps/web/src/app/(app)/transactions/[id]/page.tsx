import { notFound } from "next/navigation";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { getTransaction, listTransactions, ruleSuggestionFor } from "@/data/transactions";
import { listCategories } from "@/data/categories";
import { listEnvelopes } from "@/data/envelopes";
import { listAccounts } from "@/data/accounts";
import { formatDate, startOfMonth } from "@pocketly/domain/date";
import { Card, LinkButton } from "@/components/ui";
import { CategorizeForm } from "./categorize-form";
import { BackLink } from "@/components/back-link";

export const dynamic = "force-dynamic";

export default async function TransactionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("transactions");
  const tPayday = await getTranslations("payday");
  const tCommon = await getTranslations("common");
  const { id } = await params;
  // Come nell'app: il viewer guarda il movimento senza cambiarlo.
  const canWrite = context.role !== "viewer";

  const transaction = await getTransaction(id);
  if (!transaction) notFound();

  const [allCategories, allEnvelopes, pending, history, accounts] = await Promise.all([
    listCategories(),
    listEnvelopes({ month: startOfMonth(transaction.date) }),
    listTransactions({ uncategorized: true, limit: 200 }),
    listTransactions({ limit: 1000 }),
    listAccounts(),
  ]);

  // Il movimento si assegna solo ai Pocket del suo conto: una spesa su BPER
  // non puo finire in un Pocket di Revolut.
  const parentOf = new Map(accounts.map((account) => [account.id, account.parentId]));
  const home = (accountId: string) => parentOf.get(accountId) ?? accountId;
  const envelopes = allEnvelopes.filter((envelope) => home(envelope.accountId) === home(transaction.accountId));
  const inFamily = (envelopeId: string | null | undefined) =>
    Boolean(envelopeId && envelopes.some((envelope) => envelope.id === envelopeId));

  // Categorie piu usate prima: le pillole rapide sono quelle che servono.
  const usage = new Map<string, number>();
  for (const row of history) {
    if (row.categoryId) usage.set(row.categoryId, (usage.get(row.categoryId) ?? 0) + 1);
  }
  const categories = [...allCategories].sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0));

  // Proposta: la categoria (e il Pocket) dell'ultimo movimento con la stessa
  // controparte o la stessa descrizione gia categorizzato.
  const key = (row: { counterparty: string | null; description: string }) =>
    (row.counterparty ?? row.description).trim().toLowerCase().split(/\s+/).slice(0, 2).join(" ");
  const twin =
    transaction.categoryId === null
      ? history.find((row) => row.id !== transaction.id && row.categoryId && key(row) === key(transaction))
      : undefined;
  const suggested = twin ? categories.find((category) => category.id === twin.categoryId) : undefined;

  // La regola proposta si calcola sulla categoria che verra proposta.
  const ruleCategory = suggested ?? categories[0];
  const suggestion =
    transaction.categoryId === null && ruleCategory
      ? await ruleSuggestionFor(
          transaction.id,
          ruleCategory.id,
          inFamily(twin?.envelopeId)
            ? twin!.envelopeId
            : inFamily(ruleCategory.defaultEnvelopeId)
              ? ruleCategory.defaultEnvelopeId
              : null,
        )
      : null;

  // La coda guidata: solo uscite. Le entrate si ripartiscono, i giroconti no.
  const isQueueItem = (row: (typeof pending)[number]) => row.amount < 0 && !row.transferGroupId && !row.ignored;
  const queue = pending.filter((row) => row.id !== id && isQueueItem(row));
  const inQueue = transaction.categoryId === null && transaction.amount < 0;
  // Fuori dalla coda non c'e un "prossimo": salvando si resta qui.
  const nextId = inQueue ? (queue[0]?.id ?? null) : null;

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <BackLink fallback="/transactions" label={tCommon("back")} />

      {inQueue && queue.length > 0 ? (
        <p className="text-sm text-ink-muted">
          {t("queuePosition", { remaining: queue.length + 1 })}
        </p>
      ) : null}

      <CategorizeForm
        transaction={{
          id: transaction.id,
          description: transaction.description,
          counterparty: transaction.counterparty,
          amount: transaction.amount,
          currency: transaction.currency,
          date: transaction.date,
          dateLabel: formatDate(transaction.date, context.locale, "long"),
          accountName: transaction.accountName,
          categoryId: transaction.categoryId,
          envelopeId: transaction.envelopeId,
          ignored: transaction.ignored,
          isTransfer: transaction.transferGroupId !== null,
        }}
        categories={categories.map((category) => ({
          id: category.id,
          name: category.name,
          kind: category.kind,
          // Il Pocket predefinito della categoria vale solo se e di questo conto.
          defaultEnvelopeId: inFamily(category.defaultEnvelopeId) ? category.defaultEnvelopeId : null,
        }))}
        envelopes={envelopes.map((envelope) => ({
          id: envelope.id,
          name: envelope.name,
          kind: envelope.kind,
          accountName: envelope.accountName,
          mainAccountName: envelope.mainAccountName,
          color: envelope.color,
          availableCents: envelope.availableCents,
        }))}
        suggestion={suggestion ? { value: suggestion.rule.value, wouldMatch: suggestion.wouldMatch } : null}
        locale={context.locale}
        nextId={nextId}
        inQueue={inQueue}
        suggestedCategoryId={suggested?.id ?? null}
        suggestedEnvelopeId={inFamily(twin?.envelopeId) ? twin!.envelopeId : null}
        canWrite={canWrite}
      />

      {/* Un'entrata vera (non un giroconto) si ripartisce da qui. Il viewer apre solo quella gia fatta. */}
      {transaction.amount > 0 &&
      transaction.transferGroupId === null &&
      !transaction.ignored &&
      (canWrite || transaction.incomeEventId) ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="min-w-0">
            <p className="font-semibold text-ink">
              {transaction.incomeEventId ? tPayday("splitDone") : tPayday("splitThis")}
            </p>
            <p className="text-sm text-ink-muted">
              {transaction.incomeEventId ? tPayday("splitDoneDesc") : tPayday("splitThisDesc")}
            </p>
          </div>
          <LinkButton
            href={
              transaction.incomeEventId
                ? `/payday/${transaction.incomeEventId}`
                : `/payday?transaction=${transaction.id}#start`
            }
            variant={transaction.incomeEventId ? "secondary" : "primary"}
          >
            {transaction.incomeEventId ? tPayday("splitOpen") : tPayday("start")}
          </LinkButton>
        </Card>
      ) : null}
    </div>
  );
}
