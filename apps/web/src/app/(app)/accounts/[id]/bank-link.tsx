import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { bankEnabled, listBankConnections } from "@/data/bank";
import { formatDate } from "@pocketly/domain/date";
import { Alert, Badge, Button, Card, CardBody, CardHeader, CardTitle, LinkButton } from "@/components/ui";
import { detachBankAccountAction } from "@/app/actions/bank";
import { SyncNowForm } from "../bank/[id]/forms";
import { AttachBankForm } from "./attach-bank-form";
import { BankPocketsForm, type BankPocketRow } from "./bank-pockets-form";

/**
 * Collegamento bancario del conto: da dove arrivano saldo e movimenti.
 * Si sceglie un conto bancario gia autorizzato, o si collega una banca
 * nuova e si torna qui.
 */
export async function AccountBankLink({
  account,
  locale,
  role,
  justConnected,
  askConnect = false,
  pockets = [],
}: {
  account: {
    id: string;
    name: string;
    parentId: string | null;
    currency: string;
    isDefault: boolean;
    virtual?: boolean;
    archived: boolean;
  };
  locale: string;
  role: "owner" | "member" | "viewer";
  justConnected: boolean;
  /** Appena creato scegliendo "Collego la banca": la sezione si mette in evidenza. */
  askConnect?: boolean;
  /** Pocket del conto (escluso il Principale), per abbinare quelli della banca. */
  pockets?: { id: string; name: string }[];
}) {
  const t = await getTranslations("bank");
  const [enabled, connections] = await Promise.all([bankEnabled(), listBankConnections()]);
  if (account.archived) return null;

  const canWrite = role !== "viewer";
  const linked = connections.flatMap((connection) =>
    connection.accounts
      .filter((bankAccount) => bankAccount.accountId === account.id)
      .map((bankAccount) => ({ connection, bankAccount })),
  )[0];
  const available = connections
    .filter((connection) => connection.status === "active")
    .flatMap((connection) =>
      connection.accounts
        .filter((bankAccount) => !bankAccount.accountId && bankAccount.currency === account.currency)
        .map((bankAccount) => ({
          id: bankAccount.id,
          name: bankAccount.name ?? "",
          bank: connection.aspspName,
          iban: Boolean(bankAccount.ibanMasked),
          label: `${connection.aspspName} · ${bankAccount.name ?? bankAccount.ibanMasked ?? "—"}`,
        })),
    );

  // Proposta solo se e evidente: stesso nome, o un conto principale e la
  // banca che porta il suo nome ("BPER" e "BPER Banca"). Altrimenti si sceglie
  // a mano: proporre il primo conto della lista abbinava la banca sbagliata.
  const normalize = (value: string) => value.trim().toLocaleLowerCase();
  const sameBank = (bank: string) => {
    const a = normalize(bank);
    const b = normalize(account.name);
    return a.length > 0 && b.length > 0 && (a.includes(b) || b.includes(a));
  };
  const suggested =
    available.find((option) => normalize(option.name) === normalize(account.name)) ??
    (account.parentId ? undefined : available.find((option) => option.iban && sameBank(option.bank)));
  // Pocket della banca: gli altri conti della stessa connessione e valuta.
  // Si propone il Pocket con lo stesso nome, altrimenti di crearlo.
  const pocketIds = new Set(pockets.map((pocket) => pocket.id));
  const takenPockets = new Set(
    connections.flatMap((connection) => connection.accounts.flatMap((row) => (row.accountId ? [row.accountId] : []))),
  );
  const bankPockets: BankPocketRow[] =
    linked && !account.parentId
      ? linked.connection.accounts
          .filter((row) => row.id !== linked.bankAccount.id && row.currency === account.currency)
          .filter((row) => !row.accountId || pocketIds.has(row.accountId))
          .map((row) => {
            const sameName = pockets.find(
              (pocket) => normalize(pocket.name) === normalize(row.name ?? "") && !takenPockets.has(pocket.id),
            );
            return {
              bankAccountId: row.id,
              name: row.name ?? row.ibanMasked ?? "—",
              suggested: sameName?.id ?? "__new__",
              linkedTo: row.accountId,
            };
          })
      : [];

  const options = suggested
    ? [suggested, ...available.filter((option) => option.id !== suggested.id)]
    : available;

  return (
    <Card id="bank" tone={askConnect && !linked ? "accent" : "plain"}>
      <CardHeader>
        <CardTitle>{t("accountSection")}</CardTitle>
        {linked ? (
          <Badge
            tone={
              linked.connection.consent === "expired"
                ? "critical"
                : linked.connection.consent === "expiring"
                  ? "warning"
                  : "good"
            }
          >
            {linked.connection.consent === "expired"
              ? t("statusExpired")
              : linked.connection.consent === "expiring"
                ? t("statusExpiring")
                : t("statusOk")}
          </Badge>
        ) : null}
      </CardHeader>
      <CardBody className="space-y-4">
        {account.isDefault ? (
          <p className="text-sm text-ink-muted">{t("defaultPocketLinked")}</p>
        ) : account.virtual && !linked ? (
          <p className="text-sm text-ink-muted">{t("virtualPocketNote")}</p>
        ) : linked ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {linked.connection.aspspName} · {linked.bankAccount.name ?? linked.bankAccount.ibanMasked}
                </p>
                <p className="text-xs text-ink-muted">
                  {linked.bankAccount.lastSyncedAt
                    ? t("syncedOn", { date: formatDate(linked.bankAccount.lastSyncedAt.slice(0, 10), locale) })
                    : t("neverSynced")}
                </p>
              </div>
              {canWrite ? (
                <form action={detachBankAccountAction}>
                  <input type="hidden" name="accountId" value={account.id} />
                  <input type="hidden" name="bankAccountId" value={linked.bankAccount.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    {t("detach")}
                  </Button>
                </form>
              ) : null}
            </div>
            {linked.connection.consent === "expired" ? (
              <Alert tone="critical">
                {t("consentExpiredDesc")}{" "}
                <Link href={`/accounts/bank/${linked.connection.id}`} className="font-semibold underline">
                  {t("renew")}
                </Link>
              </Alert>
            ) : null}
            {bankPockets.length > 0 ? (
              <div className="rounded-card border border-border p-4">
                <p className="font-semibold text-ink">{t("bankPocketsTitle")}</p>
                <p className="mb-2 text-xs text-ink-muted">{t("bankPocketsDesc")}</p>
                {canWrite ? (
                  <BankPocketsForm
                    mainAccountId={account.id}
                    currency={account.currency}
                    rows={bankPockets}
                    pockets={pockets.filter((pocket) => !takenPockets.has(pocket.id) || bankPockets.some((row) => row.linkedTo === pocket.id))}
                  />
                ) : null}
              </div>
            ) : null}
            {canWrite && linked.connection.status === "active" ? (
              <SyncNowForm connectionId={linked.connection.id} />
            ) : null}
          </>
        ) : !enabled ? (
          <p className="text-sm text-ink-muted">
            {t("cardDisabled")}{" "}
            <Link href="/accounts/bank/new" className="font-semibold text-accent hover:underline">
              {t("setup")}
            </Link>
          </p>
        ) : (
          <>
            {justConnected ? <Alert tone="good">{t("pickAfterConsent")}</Alert> : null}
            <p className="text-sm text-ink-muted">
              {askConnect ? t("askConnectIntro") : t("accountNotLinked")}
            </p>
            {canWrite && options.length > 0 ? (
              <AttachBankForm
                accountId={account.id}
                suggestedId={suggested?.id ?? null}
                options={options.map(({ id, label }) => ({ id, label }))}
              />
            ) : null}
            {role === "owner" ? (
              <LinkButton href={`/accounts/bank/new?account=${account.id}`} variant="secondary" size="sm">
                {available.length > 0 ? t("connectAnother") : t("connect")}
              </LinkButton>
            ) : null}
          </>
        )}
      </CardBody>
    </Card>
  );
}
