import { getTranslations } from "next-intl/server";
import type { TodoItem } from "@/data/todo";
import { formatMoney } from "@pocketly/domain/money";
import { Card, LinkButton, cn } from "@/components/ui";

/**
 * "Da fare": solo le prossime azioni, una riga e un bottone ciascuna. Se non
 * c'e niente, lo dice e basta.
 */
export async function TodoCard({ items, locale, currency }: { items: TodoItem[]; locale: string; currency: string }) {
  const t = await getTranslations("todo");

  if (items.length === 0) {
    return (
      <Card tone="good" className="flex items-center gap-3 p-5">
        <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-good text-white">
          ✓
        </span>
        <div>
          <p className="font-bold text-ink">{t("allDone")}</p>
          <p className="text-sm text-ink-secondary">{t("allDoneDesc")}</p>
        </div>
      </Card>
    );
  }

  const money = (cents: number, code = currency) => formatMoney(cents, code, locale, { compact: true });

  const row = (item: TodoItem): { title: string; detail?: string; href: string; action: string; tone: string } => {
    switch (item.type) {
      case "consent":
        return {
          title: item.status === "expired" ? t("consentExpired", { bank: item.bank }) : t("consentExpiring", { bank: item.bank, days: item.days }),
          href: `/accounts/bank/${item.connectionId}`,
          action: t("renew"),
          tone: "bg-critical",
        };
      case "income":
        return {
          title: t("income", { amount: money(item.amountCents, item.currency) }),
          detail: item.description,
          href: `/payday?transaction=${item.transactionId}#start`,
          action: t("split"),
          tone: "bg-good",
        };
      case "split":
        return {
          title: item.unassignedCents !== 0 ? t("splitUnassigned", { amount: money(item.unassignedCents, item.currency) }) : t("splitPending", { count: item.pendingLines }),
          href: `/payday/${item.incomeId}?step=${item.unassignedCents !== 0 ? 2 : 3}`,
          action: t("resume"),
          tone: "bg-accent",
        };
      case "overspent":
        return {
          title: t("overspent", { name: item.name, amount: money(-item.availableCents) }),
          href: `/envelopes/${item.envelopeId}`,
          action: t("cover"),
          tone: "bg-critical",
        };
      case "categorize":
        return { title: t("categorize", { count: item.count }), href: "/transactions/next", action: t("start"), tone: "bg-accent" };
      case "transfers":
        return { title: t("transfers", { count: item.count }), href: "/transactions", action: t("open"), tone: "bg-warning" };
      case "balances":
        return { title: t("balances", { count: item.count }), href: "/accounts/balances", action: t("update"), tone: "bg-warning" };
    }
  };

  return (
    <Card className="p-5">
      <h2 className="text-lg font-bold text-ink">{t("title", { count: items.length })}</h2>
      <ul className="mt-3 divide-y divide-border">
        {items.map((item, index) => {
          const view = row(item);
          return (
            <li key={`${item.type}-${index}`} className="flex items-center justify-between gap-3 py-3">
              <span className="flex min-w-0 items-center gap-3">
                <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", view.tone)} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">{view.title}</span>
                  {view.detail ? <span className="block truncate text-xs text-ink-muted">{view.detail}</span> : null}
                </span>
              </span>
              <LinkButton href={view.href} size="sm" variant={index === 0 ? "primary" : "secondary"}>
                {view.action}
              </LinkButton>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
