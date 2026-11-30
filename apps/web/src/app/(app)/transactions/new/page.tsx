import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { listAccounts } from "@/data/accounts";
import { listCategories } from "@/data/categories";
import { listEnvelopes } from "@/data/envelopes";
import { startOfMonth, today } from "@pocketly/domain/date";
import { BackLink } from "@/components/back-link";
import { NewTransactionForm } from "./new-transaction-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nuovo movimento" };

/**
 * Movimento scritto a mano: una spesa in contanti, un conto senza banca, o
 * un'entrata da ripartire senza aspettare l'estratto conto.
 */
export default async function NewTransactionPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; accountId?: string }>;
}) {
  const context = await requireContext();
  if (context.role === "viewer") redirect("/transactions");
  const t = await getTranslations("transactions");
  const tCommon = await getTranslations("common");
  const query = await searchParams;
  const day = today(context.household.timezone);

  const [accounts, categories, envelopes] = await Promise.all([
    listAccounts(),
    listCategories(),
    listEnvelopes({ month: startOfMonth(day) }),
  ]);

  // Il Principale non si sceglie: e il conto stesso. I Pocket stanno sotto il
  // loro conto, come nell'import.
  const names = new Map(accounts.map((account) => [account.id, account.name]));
  const accountOptions = accounts
    .filter((account) => !account.isDefault && !account.archived)
    .map((account) => ({
      id: account.id,
      name: account.name,
      home: account.parentId ?? account.id,
      mainAccountName: account.parentId ? (names.get(account.parentId) ?? account.name) : account.name,
    }));
  const parentOf = new Map(accounts.map((account) => [account.id, account.parentId]));

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <BackLink fallback="/transactions" label={tCommon("back")} />
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">{t("newTitle")}</h1>
        <p className="text-sm text-ink-secondary">{t("newDesc")}</p>
      </header>
      <NewTransactionForm
        today={day}
        initialKind={query.kind === "income" ? "income" : "expense"}
        initialAccountId={accountOptions.some((option) => option.id === query.accountId) ? query.accountId! : (accountOptions[0]?.id ?? "")}
        accounts={accountOptions}
        categories={categories.map((category) => ({
          id: category.id,
          name: category.name,
          kind: category.kind,
          defaultEnvelopeId: category.defaultEnvelopeId,
        }))}
        envelopes={envelopes
          .filter((envelope) => !envelope.archived)
          .map((envelope) => ({
            id: envelope.id,
            name: envelope.name,
            home: parentOf.get(envelope.accountId) ?? envelope.accountId,
            mainAccountName: envelope.mainAccountName,
            color: envelope.color,
          }))}
      />
    </div>
  );
}
