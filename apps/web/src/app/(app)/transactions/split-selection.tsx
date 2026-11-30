"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { formatMoney } from "@pocketly/domain/money";
import { cn } from "@/components/ui";

type Picked = Map<string, number>;

const SelectionContext = createContext<{
  picked: Picked;
  toggle: (id: string, amountCents: number) => void;
  clear: () => void;
} | null>(null);

/**
 * Entrate scelte dalla lista per ripartirle insieme: uno stipendio e una
 * vendita, anche arrivati su conti diversi, diventano una ripartizione sola.
 */
export function SplitSelection({
  currency,
  locale,
  children,
}: {
  currency: string;
  locale: string;
  children: ReactNode;
}) {
  const [picked, setPicked] = useState<Picked>(new Map());
  const value = useMemo(
    () => ({
      picked,
      toggle: (id: string, amountCents: number) =>
        setPicked((current) => {
          const next = new Map(current);
          if (next.has(id)) next.delete(id);
          else next.set(id, amountCents);
          return next;
        }),
      clear: () => setPicked(new Map()),
    }),
    [picked],
  );

  return (
    <SelectionContext.Provider value={value}>
      {children}
      <SplitBar currency={currency} locale={locale} />
    </SelectionContext.Provider>
  );
}

export function SelectIncome({ id, amountCents, label }: { id: string; amountCents: number; label: string }) {
  const t = useTranslations("transactions");
  const context = useContext(SelectionContext);
  if (!context) return null;
  const checked = context.picked.has(id);
  return (
    <label className="flex size-8 shrink-0 cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={() => context.toggle(id, amountCents)}
        aria-label={t("selectIncome", { name: label })}
        className="size-4 accent-[var(--color-accent)]"
      />
    </label>
  );
}

function SplitBar({ currency, locale }: { currency: string; locale: string }) {
  const t = useTranslations("transactions");
  const context = useContext(SelectionContext);
  if (!context || context.picked.size === 0) return null;
  const ids = [...context.picked.keys()];
  const total = [...context.picked.values()].reduce((sum, amount) => sum + amount, 0);

  return (
    // Sopra la barra di navigazione del telefono, in basso su desktop.
    <div className="fixed inset-x-0 bottom-20 z-30 px-4 lg:bottom-6 lg:left-64">
      <div
        role="region"
        aria-label={t("splitBarLabel")}
        className="mx-auto flex max-w-xl items-center justify-between gap-3 rounded-full bg-ink px-4 py-2.5 text-surface-1 shadow-lg"
      >
        <button
          type="button"
          onClick={context.clear}
          className="text-sm font-semibold text-surface-1/70 hover:text-surface-1"
        >
          {t("splitBarClear")}
        </button>
        <Link
          href={`/payday?transactions=${ids.join(",")}#start`}
          className={cn(
            "flex min-w-0 items-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover",
          )}
        >
          <span className="truncate">{t("splitBar", { count: ids.length })}</span>
          <span className="tabular shrink-0">· {formatMoney(total, currency, locale, { compact: true })}</span>
        </Link>
      </div>
    </div>
  );
}
