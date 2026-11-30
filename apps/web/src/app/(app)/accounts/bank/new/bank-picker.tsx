"use client";

import { useActionState, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { startBankConnectionAction } from "@/app/actions/bank";
import { idleState } from "@/lib/action-state";
import { Badge, Card, Input } from "@/components/ui";

/**
 * Elenco delle banche con ricerca. Scegliere una banca avvia il consenso:
 * il browser passa al sito della banca e torna su /accounts/bank/callback.
 */
export function BankPicker({
  banks,
  country,
  replacesConnectionId,
  returnAccountId,
}: {
  banks: { name: string; logo: string | null; beta: boolean }[];
  country: string;
  replacesConnectionId: string | null;
  returnAccountId: string | null;
}) {
  const t = useTranslations("bank");
  const tErrors = useTranslations();
  const [state, action, pending] = useActionState(startBankConnectionAction, idleState);
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? banks.filter((bank) => bank.name.toLowerCase().includes(needle)) : banks;
  }, [banks, query]);

  return (
    <Card className="space-y-4 p-5">
      <Input
        type="search"
        placeholder={t("searchBank")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={t("searchBank")}
      />

      {state.status === "error" && state.messageKey ? (
        <p className="text-sm font-medium text-critical" role="alert">
          {tErrors(state.messageKey)}
        </p>
      ) : null}

      <form action={action}>
        <input type="hidden" name="country" value={country} />
        {returnAccountId ? (
          <input type="hidden" name="returnAccountId" value={returnAccountId} />
        ) : null}
        {replacesConnectionId ? (
          <input type="hidden" name="replacesConnectionId" value={replacesConnectionId} />
        ) : null}
        {visible.length === 0 ? (
          <p className="text-sm text-ink-muted">{t("noBanks")}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {visible.map((bank) => (
              <li key={bank.name} className="min-w-0">
                <button
                  type="submit"
                  name="aspspName"
                  value={bank.name}
                  disabled={pending}
                  className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface-1 px-3.5 py-3 text-left transition-colors hover:border-accent hover:bg-surface-2 disabled:opacity-60"
                >
                  {bank.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={bank.logo}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="size-8 shrink-0 rounded-lg bg-white object-contain p-0.5" />
                  ) : (
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-sm font-bold text-ink-secondary">
                      {bank.name.slice(0, 1)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate font-semibold text-ink">{bank.name}</span>
                  {bank.beta ? <Badge tone="warning">beta</Badge> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>
      {pending ? <p className="text-sm text-ink-muted">{t("redirecting")}</p> : null}
    </Card>
  );
}
