import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { listBankConnections } from "@/data/bank";
import { formatDate } from "@pocketly/domain/date";
import { Badge, Card, CardBody, CardHeader, CardTitle } from "@/components/ui";

/**
 * Banche collegate: consensi dati, stato, ultimo aggiornamento e avviso
 * prima della scadenza. Si collega una banca dalla pagina di un conto; qui
 * si gestiscono i consensi, e la card compare solo se ce n'e almeno uno.
 */
export async function BankConnectionsCard({ locale }: { locale: string }) {
  const t = await getTranslations("bank");
  const connections = await listBankConnections();
  if (connections.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("cardTitle")}</CardTitle>
      </CardHeader>
      <CardBody>
        {(
          <ul className="divide-y divide-border">
            {connections.map((connection) => {
              const linked = connection.accounts.filter((account) => account.accountId).length;
              return (
                <li key={connection.id}>
                  <Link
                    href={`/accounts/bank/${connection.id}`}
                    className="-mx-2 flex items-center justify-between gap-3 rounded-xl px-2 py-3 hover:bg-surface-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">{connection.aspspName}</p>
                      <p className="truncate text-xs text-ink-muted">
                        {t("linkedCount", { linked, total: connection.accounts.length })}
                        {" · "}
                        {connection.lastSyncAt
                          ? t("lastSync", { date: formatDate(connection.lastSyncAt.slice(0, 10), locale) })
                          : t("neverSynced")}
                      </p>
                    </div>
                    <Badge
                      tone={
                        connection.consent === "expired" || connection.status === "error"
                          ? "critical"
                          : connection.consent === "expiring" || connection.lastError
                            ? "warning"
                            : "good"
                      }
                    >
                      {connection.consent === "expired"
                        ? t("statusExpired")
                        : connection.consent === "expiring"
                          ? t("statusExpiring")
                          : connection.lastError
                            ? t("statusError")
                            : t("statusOk")}
                    </Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
