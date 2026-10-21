/**
 * Aggiornamento rapido dei saldi, come il pannello del sito: un campo per
 * Pocket, un salvataggio solo. Il valore attuale e precompilato, cosi si
 * corregge solo quello che e cambiato; i saldi invariati non si riscrivono.
 *
 * I conti principali non hanno un campo: il loro saldo e la somma dei Pocket.
 */
import { useState } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { formatMoney, parseAmountToCents, toMajor } from "@pocketly/domain/money";
import { formatDate } from "@pocketly/domain/date";
import { useAction, type AccountWithBalance } from "@/data/queries";
import { api, ApiError } from "@/lib/api";
import { space } from "@/lib/theme";
import { Button, Card, Field, Text, useErrorMessage } from "./ui";

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** Valore modificabile: numero semplice, senza simbolo di valuta. */
function formatPlain(cents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(toMajor(cents, currency));
}

export function BalancesPanel({
  accounts,
  locale,
  today,
  limit,
  onlyUnlinked = false,
  excludeIds,
}: {
  accounts: AccountWithBalance[];
  locale: string;
  today: string;
  /** Quanti campi mostrare prima di "+ altri N Pocket". */
  limit?: number;
  /** Ci sono conti collegati alla banca: qui restano solo gli altri. */
  onlyUnlinked?: boolean;
  /** Pocket senza campo (si aggiornano dalla banca); i conti restano per i nomi. */
  excludeIds?: ReadonlySet<string>;
}) {
  const t = useTranslations("balances");
  const message = useErrorMessage();
  const [expanded, setExpanded] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<{ tone: "good" | "critical"; text: string } | null>(null);

  // Un gruppo per conto principale, in ordine alfabetico: prima il Pocket di
  // default, poi gli altri in ordine alfabetico.
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const groups = new Map<string, { title: string; rows: AccountWithBalance[] }>();
  for (const account of accounts) {
    const parent = account.parentId ? byId.get(account.parentId) : undefined;
    if (!parent || excludeIds?.has(account.id)) continue;
    const group = groups.get(parent.id) ?? { title: parent.name, rows: [] };
    group.rows.push(account);
    groups.set(parent.id, group);
  }
  const rows = [...groups.values()]
    .sort((a, b) => collator.compare(a.title, b.title))
    .flatMap((group) =>
      [...group.rows]
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || collator.compare(a.name, b.name))
        .map((account) => ({ account, label: `${group.title} · ${account.name}` })),
    );
  const visible = limit && !expanded ? rows.slice(0, limit) : rows;
  const hidden = rows.length - visible.length;

  const valueOf = (account: AccountWithBalance) =>
    values[account.id] ?? formatPlain(account.balanceCents, account.currency, locale);

  const save = useAction((updates: { accountId: string; amount: number }[]) =>
    api.post<{ saved: number; skipped: string[] }>("/balances", { date: today, updates }),
  );

  async function submit() {
    const updates: { accountId: string; amount: number }[] = [];
    const wrong = new Set<string>();
    for (const { account } of rows) {
      const text = valueOf(account).trim();
      if (text === "") continue;
      const amount = parseAmountToCents(text, account.currency);
      if (amount === null) {
        wrong.add(account.id);
        continue;
      }
      // Un saldo identico a quello gia registrato non va riscritto.
      if (amount === account.balanceCents) continue;
      updates.push({ accountId: account.id, amount });
    }
    setInvalid(wrong);
    if (wrong.size > 0) {
      setStatus({ tone: "critical", text: t("invalidAmount") });
      return;
    }
    if (updates.length === 0) {
      setStatus({ tone: "good", text: t("nothingToSave") });
      return;
    }
    try {
      const result = await save.mutateAsync(updates);
      setValues({});
      setStatus({ tone: "good", text: t("saved", { count: result.saved }) });
    } catch (error) {
      setStatus({
        tone: "critical",
        text:
          error instanceof ApiError && error.code === "futureDate"
            ? t("futureDate")
            : error instanceof ApiError && error.status === 0
              ? message(error)
              : t("saveFailed"),
      });
    }
  }

  return (
    <Card>
      <View style={{ gap: 2 }}>
        <Text variant="subheading">{t("title")}</Text>
        <Text variant="small" tone="secondary">
          {onlyUnlinked ? t("subtitleUnlinked") : t("subtitle")}
        </Text>
      </View>

      {rows.length === 0 ? (
        <Text variant="small" tone="muted">
          {t("allLinked")}
        </Text>
      ) : null}

      {visible.map(({ account, label }) => (
        <Field
          key={account.id}
          label={label}
          value={valueOf(account)}
          onChangeText={(text) => setValues((prev) => ({ ...prev, [account.id]: text }))}
          keyboardType="decimal-pad"
          error={invalid.has(account.id) ? t("invalidAmount") : null}
          hint={
            account.balanceDate
              ? t("lastUpdateOn", {
                  amount: formatMoney(account.balanceCents, account.currency, locale, { compact: true }),
                  date: formatDate(account.balanceDate, locale),
                })
              : t("never")
          }
        />
      ))}

      {hidden > 0 ? (
        <Button
          title={t("showMore", { count: hidden })}
          variant="ghost"
          size="sm"
          onPress={() => setExpanded(true)}
          style={{ alignSelf: "flex-start" }}
        />
      ) : null}

      {status ? (
        <Text variant="small" tone={status.tone} style={{ fontWeight: "600" }}>
          {status.text}
        </Text>
      ) : null}

      {rows.length > 0 ? (
        <Button
          title={save.isPending ? t("saving") : t("saveAll")}
          loading={save.isPending}
          onPress={() => void submit()}
          style={{ marginTop: space.xs }}
        />
      ) : null}
    </Card>
  );
}
