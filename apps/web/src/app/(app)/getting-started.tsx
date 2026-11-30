import { getTranslations } from "next-intl/server";
import { Card, LinkButton, cn } from "@/components/ui";

export type SetupProgress = {
  hasAccounts: boolean;
  hasTransactions: boolean;
  hasIncomes: boolean;
};

export function setupComplete(progress: SetupProgress): boolean {
  return progress.hasAccounts && progress.hasTransactions && progress.hasIncomes;
}

/**
 * I primi passi, finche non sono fatti: conti, movimenti, prima ripartizione.
 * Al posto di "Tutto a posto", che a un'app vuota non si puo dire.
 */
export async function GettingStartedCard({ progress, canWrite }: { progress: SetupProgress; canWrite: boolean }) {
  const t = await getTranslations("dashboard");
  const steps = [
    { done: progress.hasAccounts, title: t("setupAccounts"), detail: t("setupAccountsDesc"), href: "/accounts", action: t("setupAccountsAction") },
    { done: progress.hasTransactions, title: t("setupTransactions"), detail: t("setupTransactionsDesc"), href: "/transactions/new", action: t("setupTransactionsAction") },
    { done: progress.hasIncomes, title: t("setupIncome"), detail: t("setupIncomeDesc"), href: "/payday", action: t("setupIncomeAction") },
  ];
  const doneCount = steps.filter((step) => step.done).length;
  // Il bottone sta solo sul primo passo da fare: uno alla volta.
  const next = steps.findIndex((step) => !step.done);

  return (
    <Card className="p-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-bold text-ink">{t("setupTitle")}</h2>
        <span className="text-sm font-semibold text-ink-secondary">
          {t("setupProgress", { done: doneCount, total: steps.length })}
        </span>
      </div>
      <ol className="space-y-2.5">
        {steps.map((step, index) => (
          <li
            key={step.title}
            className={cn(
              "flex gap-3 rounded-card p-3.5",
              index === next ? "border-2 border-accent bg-surface-3" : "bg-surface-2",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                step.done ? "bg-good text-white" : index === next ? "bg-accent text-white" : "border border-border bg-surface-1 text-ink-secondary",
              )}
            >
              {step.done ? "✓" : index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("font-bold", step.done ? "text-ink-secondary line-through" : "text-ink")}>
                {step.title}
                {step.done ? <span className="sr-only"> · {t("setupDone")}</span> : null}
              </p>
              {step.done ? null : <p className="text-sm text-ink-secondary">{step.detail}</p>}
              {index === next && canWrite ? (
                <LinkButton href={step.href} className="mt-2.5">
                  {step.action}
                </LinkButton>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
