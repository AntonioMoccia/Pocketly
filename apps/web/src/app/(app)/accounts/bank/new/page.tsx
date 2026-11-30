import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireContext } from "@/lib/session";
import { ApiError } from "@/lib/api";
import { bankEnabled, listAspsps } from "@/data/bank";
import { Alert, Card, PageHeader } from "@/components/ui";
import { BankPicker } from "./bank-picker";

export const dynamic = "force-dynamic";
export const metadata = { title: "Collega banca" };

/** Errori che possono arrivare dal ritorno della banca. */
const KNOWN_ERRORS = [
  "denied",
  "bankStateInvalid",
  "bankNoAccounts",
  "bank_consent_expired",
  "bank_upstream",
];

export default async function NewBankConnectionPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; country?: string; replaces?: string; account?: string }>;
}) {
  const context = await requireContext();
  const t = await getTranslations("bank");
  const query = await searchParams;
  const country = /^[A-Z]{2}$/.test(query.country ?? "") ? query.country! : "IT";

  const enabled = await bankEnabled();
  // Se Enable Banking rifiuta (chiave sbagliata, app non attiva) o non
  // risponde, la pagina lo dice invece di andare in errore.
  let banks: Awaited<ReturnType<typeof listAspsps>> = [];
  let providerError: string | null = null;
  if (enabled && context.role === "owner") {
    try {
      banks = await listAspsps(country);
    } catch (error) {
      providerError =
        error instanceof ApiError && error.code === "bank_unauthorized"
          ? t("providerUnauthorized")
          : t("providerDown");
    }
  }
  const error = query.error
    ? KNOWN_ERRORS.includes(query.error)
      ? t(`callbackErrors.${query.error}`)
      : t("callbackErrors.generic")
    : null;

  return (
    <div className="max-w-3xl space-y-5">
      <Link
        href={query.account ? `/accounts/${encodeURIComponent(query.account)}` : "/accounts"}
        className="text-sm font-semibold text-accent hover:underline"
      >
        ← {t("backToAccounts")}
      </Link>
      <PageHeader title={t("connectTitle")} description={t("connectSubtitle")} />

      {error ? <Alert tone="critical">{error}</Alert> : null}
      {providerError ? <Alert tone="critical">{providerError}</Alert> : null}

      {!enabled ? (
        <Card className="space-y-2 p-5 text-sm text-ink-secondary">
          <p className="font-semibold text-ink">{t("notConfiguredTitle")}</p>
          <p>{t("notConfiguredDesc")}</p>
          <pre className="overflow-x-auto rounded-xl bg-surface-2 p-3 text-xs text-ink">
            {"ENABLE_BANKING_APP_ID=...\nENABLE_BANKING_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----..."}
          </pre>
        </Card>
      ) : context.role !== "owner" ? (
        <Alert tone="warning">{t("ownerOnly")}</Alert>
      ) : providerError ? null : (
        <BankPicker
          // Loghi solo da indirizzi https: niente contenuti misti o schemi strani.
          banks={banks.map((bank) => ({
            name: bank.name,
            logo: bank.logo?.startsWith("https://") ? bank.logo : null,
            beta: bank.beta,
          }))}
          country={country}
          replacesConnectionId={query.replaces ?? null}
          returnAccountId={query.account ?? null}
        />
      )}

      <p className="text-xs text-ink-muted">{t("privacyNote")}</p>
    </div>
  );
}
