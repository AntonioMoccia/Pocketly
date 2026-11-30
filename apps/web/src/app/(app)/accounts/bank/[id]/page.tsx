import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { getBankConnection } from "@/data/bank";
import { listAccounts } from "@/data/accounts";
import { formatDate } from "@pocketly/domain/date";
import { Alert, Badge, Button, Card, CardBody, CardHeader, CardTitle, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { disconnectBankAction, renewBankConnectionAction } from "@/app/actions/bank";
import { LinkAccountForm, SetupConnectionForm, SyncNowForm } from "./forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Banca collegata" };

export default async function BankConnectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ linked?: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("bank");
  const tCommon = await getTranslations("common");
  const { id } = await params;
  const { linked } = await searchParams;

  const [connection, accounts] = await Promise.all([getBankConnection(id), listAccounts()]);
  if (!connection) notFound();

  const canWrite = context.role !== "viewer";
  const isOwner = context.role === "owner";
  // Conti principali e Pocket (Revolut li espone come conti separati). Il
  // Principale no: si aggiorna abbinando il conto a cui appartiene.
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const linkable = accounts
    .filter((account) => !account.isDefault)
    .map((account) => ({
      id: account.id,
      currency: account.currency,
      name: account.parentId
        ? `${byId.get(account.parentId)?.name ?? "?"} · ${account.name}`
        : account.name,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const unlinked = connection.accounts.filter((account) => !account.accountId).length;
  // I conti senza IBAN (i Pocket di Revolut) vanno sotto il conto con l'IBAN.
  const pendingPockets = connection.accounts.filter((account) => !account.accountId && !account.ibanMasked).length;
  const pendingMains = unlinked - pendingPockets;

  return (
    <div className="max-w-3xl space-y-5">
      <Link href="/accounts" className="text-sm font-semibold text-accent hover:underline">
        ← {t("backToAccounts")}
      </Link>
      <PageHeader
        eyebrow={t("connectionEyebrow")}
        title={connection.aspspName}
        description={
          connection.consentValidUntil
            ? t("consentUntil", { date: formatDate(connection.consentValidUntil.slice(0, 10), context.locale) })
            : undefined
        }
      />

      {linked && unlinked > 0 ? <Alert tone="good">{t("linkedIntro")}</Alert> : null}
      {connection.consent === "expired" ? (
        <Alert tone="critical" title={t("consentExpiredTitle")}>
          {t("consentExpiredDesc")}
        </Alert>
      ) : connection.consent === "expiring" ? (
        <Alert tone="warning" title={t("consentExpiringTitle")}>
          {t("consentExpiringDesc")}
        </Alert>
      ) : null}

      {canWrite && unlinked > 0 ? (
        <Card tone="accent" className="space-y-3 p-5">
          <p className="font-semibold text-ink">{t("setupTitle")}</p>
          <p className="text-sm text-ink-secondary">{t("setupDesc", { bank: connection.aspspName })}</p>
          <SetupConnectionForm
            connectionId={connection.id}
            label={t("setupButton", { accounts: pendingMains, pockets: pendingPockets })}
          />
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("accountsFound")}</CardTitle>
        </CardHeader>
        <CardBody>
          <ul className="divide-y divide-border">
            {connection.accounts.map((bankAccount) => (
              <li key={bankAccount.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">
                      {bankAccount.name ?? t("unnamedAccount")}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {[bankAccount.ibanMasked, bankAccount.currency].filter(Boolean).join(" · ")}
                      {bankAccount.lastSyncedAt
                        ? ` · ${t("syncedOn", { date: formatDate(bankAccount.lastSyncedAt.slice(0, 10), context.locale) })}`
                        : ""}
                    </p>
                  </div>
                  {bankAccount.accountId ? (
                    <Badge tone="good">→ {bankAccount.accountName}</Badge>
                  ) : (
                    <Badge tone="warning">{t("notLinked")}</Badge>
                  )}
                </div>
                {canWrite ? (
                  <LinkAccountForm
                    // Dopo il salvataggio il modulo riparte dal conto abbinato:
                    // niente "Crea" rimasto selezionato da ripremere.
                    key={`${bankAccount.id}:${bankAccount.accountId ?? ""}`}
                    asPocket={!bankAccount.ibanMasked}
                    connectionId={connection.id}
                    bankAccountId={bankAccount.id}
                    current={bankAccount.accountId}
                    options={linkable
                      .filter((account) => account.currency === bankAccount.currency)
                      .map((account) => ({ id: account.id, name: account.name }))}
                  />
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-muted">{t("linkHelp")}</p>
        </CardBody>
      </Card>

      {canWrite && connection.status === "active" ? <SyncNowForm connectionId={connection.id} /> : null}

      {isOwner ? (
        <div className="flex flex-wrap items-center gap-2">
          <form action={renewBankConnectionAction}>
            <input type="hidden" name="connectionId" value={connection.id} />
            <input type="hidden" name="aspspName" value={connection.aspspName} />
            <input type="hidden" name="country" value={connection.aspspCountry} />
            <Button type="submit" variant="secondary">
              {t("renew")}
            </Button>
          </form>
          <ConfirmButton
            action={disconnectBankAction}
            label={t("disconnect")}
            question={t("disconnectQuestion")}
            confirmLabel={t("disconnect")}
            cancelLabel={tCommon("cancel")}
          >
            <input type="hidden" name="connectionId" value={connection.id} />
          </ConfirmButton>
        </div>
      ) : null}
    </div>
  );
}
