"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { commitImportAction, previewImportAction } from "@/app/actions/transactions";
import { idleState, type ActionState } from "@/lib/action-state";
import { Button, Card, Field, Input, Select, Table, TableWrap, Td, Th, cn } from "@/components/ui";
import { formatMoney } from "@pocketly/domain/money";
import { GroupedPicker } from "@/components/grouped-picker";

type PreviewRow = {
  date: string;
  description: string;
  amountCents: number;
  currency: string | null;
  duplicate: boolean;
  categoryId: string | null;
};

type Preview = {
  headers: string[];
  delimiter: string;
  columnMap: Record<string, string | undefined>;
  rows: PreviewRow[];
  errors: { line: number; reason: string }[];
  counts: {
    total: number;
    duplicates: number;
    fresh: number;
    categorized: number;
    uncategorized: number;
  };
};

type PreviewState = ActionState & {
  preview?: unknown;
  filename?: string;
  accountId?: string;
};

/**
 * Import in due tempi: l'anteprima non scrive nulla, la conferma scrive. Chi
 * importa un estratto conto deve poter vedere cosa succede prima che succeda.
 */
export function ImportWizard({
  accounts,
  locale,
}: {
  accounts: { id: string; name: string; mainAccountName: string; currency: string }[];
  locale: string;
}) {
  const t = useTranslations("import");
  const tCommon = useTranslations("common");
  const [previewState, previewAction, previewPending] = useActionState<PreviewState, FormData>(
    previewImportAction,
    idleState,
  );
  const [commitState, commitAction, commitPending] = useActionState(commitImportAction, idleState);
  const [accountId, setAccountId] = useState<string | null>(accounts[0]?.id ?? null);

  const preview = previewState.preview as Preview | undefined;
  const chosen = accounts.find((account) => account.id === previewState.accountId);
  const example = preview?.rows.find((row) => !row.duplicate) ?? preview?.rows[0];

  // Campo di Pocketly -> colonna del file, con un valore d'esempio.
  const mapping = preview
    ? [
        { field: tCommon("date"), column: preview.columnMap.date, sample: example?.date },
        { field: t("fieldDescription"), column: preview.columnMap.description, sample: example?.description },
        {
          field: tCommon("amount"),
          column: preview.columnMap.amount ?? [preview.columnMap.debit, preview.columnMap.credit].filter(Boolean).join(" / "),
          sample: example ? (example.amountCents / 100).toFixed(2) : undefined,
        },
        { field: tCommon("currency"), column: preview.columnMap.currency, sample: example?.currency ?? undefined },
        { field: t("fieldCounterparty"), column: preview.columnMap.counterparty, sample: undefined },
      ].filter((row) => row.column)
    : [];

  const steps = [t("stepFile"), t("stepColumns"), t("stepCategorize")];
  const current = preview ? 2 : 1;

  return (
    <div className="space-y-4">
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {steps.map((label, index) => {
          const number = index + 1;
          const done = number < current;
          const active = number === current;
          return (
            <li
              key={label}
              className={cn(
                "flex items-center gap-3 rounded-card px-4 py-3",
                active ? "border-2 border-accent bg-surface-1" : done ? "bg-good-soft" : "bg-surface-2",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                  active ? "bg-accent text-white" : done ? "bg-good text-white" : "bg-surface-1 text-ink-muted",
                )}
              >
                {done ? "✓" : number}
              </span>
              <span className="truncate text-sm font-semibold text-ink">{label}</span>
            </li>
          );
        })}
      </ol>

    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
      <div className="space-y-4">
        {preview ? (
          <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-sm font-extrabold text-ink-secondary">
                CSV
              </span>
              <div className="min-w-0">
                <p className="truncate font-bold text-ink">{previewState.filename}</p>
                <p className="text-sm text-ink-muted">{t("fileRows", { count: preview.counts.total })}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold text-ink-secondary">{t("account")}</p>
              <p className="font-semibold text-ink">
                {chosen ? (chosen.mainAccountName === chosen.name ? chosen.name : `${chosen.mainAccountName} · ${chosen.name}`) : "—"}
              </p>
              <a href="/transactions/import" className="text-xs font-semibold text-accent hover:underline">
                {t("changeFile")}
              </a>
            </div>
          </Card>
        ) : null}

        <Card className={cn("p-5", preview ? "hidden" : null)}>
          <h2 className="text-lg font-bold text-ink">{t("step1")}</h2>
          <form action={previewAction} className="mt-4 space-y-4">
            <Field label={t("account")} htmlFor="import-account" hint={t("accountHelp")}>
              <GroupedPicker
                id="import-account"
                name="accountId"
                value={accountId}
                onChange={setAccountId}
                options={accounts}
              />
            </Field>

            <Field label={t("file")} htmlFor="import-file" hint={t("fileHelp")}>
              <Input
                id="import-file"
                name="file"
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                required
                className="h-auto py-2.5 file:mr-3 file:rounded-full file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-ink"
              />
            </Field>

            <details className="rounded-field border border-border p-3.5">
              <summary className="cursor-pointer text-sm font-medium text-ink-secondary">
                {t("advanced")}
              </summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label={t("delimiter")} htmlFor="import-delimiter" hint={t("delimiterHelp")}>
                  <Select id="import-delimiter" name="delimiter" defaultValue="">
                    <option value="">{t("auto")}</option>
                    <option value=",">,</option>
                    <option value=";">;</option>
                    <option value="\t">Tab</option>
                  </Select>
                </Field>
                <Field label={t("dateFormat")} htmlFor="import-date-format">
                  <Select id="import-date-format" name="dateFormat" defaultValue="">
                    <option value="">{t("auto")}</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  </Select>
                </Field>
              </div>
            </details>

            {previewState.status === "error" ? (
              <p className="text-sm font-medium text-critical" role="alert">
                {previewState.messageKey === "import.columnsMissing"
                  ? t("columnsMissing")
                  : previewState.messageKey === "import.tooLarge"
                    ? t("tooLarge")
                    : previewState.messageKey === "import.noFile"
                      ? t("noFile")
                      : tCommon("error")}
              </p>
            ) : null}

            <Button type="submit" disabled={previewPending}>
              {previewPending ? t("reading") : t("readFile")}
            </Button>
          </form>
        </Card>

        {preview ? (
          <Card className="p-5">
            <h2 className="text-lg font-bold text-ink">{t("columns")}</h2>
            <TableWrap className="mt-4">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("pocketlyField")}</Th>
                    <Th>{t("fileColumn")}</Th>
                    <Th>{t("sample")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {mapping.map((row, index) => (
                    <tr key={row.field} className={cn(index % 2 === 0 ? "bg-surface-2/60" : null)}>
                      <Td className="font-semibold text-ink">{row.field}</Td>
                      <Td>{row.column}</Td>
                      <Td className="max-w-48 truncate text-ink-secondary">{row.sample ?? "—"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>

            <details className="mt-4 rounded-field border border-border p-3.5">
              <summary className="cursor-pointer text-sm font-medium text-ink-secondary">
                {t("rowsPreview", { count: preview.rows.length })}
              </summary>
            <TableWrap className="mt-4">
              <Table>
                <thead>
                  <tr>
                    <Th>{tCommon("date")}</Th>
                    <Th>{tCommon("name")}</Th>
                    <Th className="text-right">{tCommon("amount")}</Th>
                    <Th>{tCommon("status")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 12).map((row, index) => (
                    <tr key={index} className="border-t border-border">
                      <Td className="whitespace-nowrap">{row.date}</Td>
                      <Td className="max-w-56 truncate">{row.description}</Td>
                      <Td className="tabular text-right font-semibold">
                        {formatMoney(row.amountCents, row.currency ?? "EUR", locale)}
                      </Td>
                      <Td
                        className={cn(
                          "text-xs",
                          row.duplicate
                            ? "text-ink-muted"
                            : row.categoryId
                              ? "text-good"
                              : "text-accent",
                        )}
                      >
                        {row.duplicate
                          ? t("rowDuplicate")
                          : row.categoryId
                            ? t("rowCategorized")
                            : t("rowToCategorize")}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>

            {preview.rows.length > 12 ? (
              <p className="mt-2 text-xs text-ink-muted">
                {t("moreRows", { count: preview.rows.length - 12 })}
              </p>
            ) : null}
            </details>

            {preview.errors.length > 0 ? (
              <p className="mt-3 text-sm text-warning">
                {t("rowErrors", { count: preview.errors.length })}
              </p>
            ) : null}
          </Card>
        ) : null}
      </div>

      {preview ? (
        <Card tone="accent" className="p-5 lg:sticky lg:top-20">
          <h2 className="text-lg font-bold text-ink">{t("summary")}</h2>

          <dl className="mt-3 space-y-2 text-sm">
            <Row label={t("rowsInFile")} value={preview.counts.total} />
            <Row label={t("alreadyImported")} value={preview.counts.duplicates} muted />
            <div className="border-t border-border pt-2">
              <Row label={t("newTransactions")} value={preview.counts.fresh} strong />
            </div>
            <Row label={t("categorizedByRules")} value={preview.counts.categorized} indent />
            <Row label={t("toCategorize")} value={preview.counts.uncategorized} indent />
          </dl>

          {preview.counts.fresh > 0 ? (
            <p className="mt-3 rounded-2xl bg-surface-1 p-3 text-sm text-ink-secondary">
              {t("ratePreview", {
                percent: Math.round(
                  (preview.counts.categorized / Math.max(1, preview.counts.fresh)) * 100,
                ),
              })}
            </p>
          ) : null}

          <form action={commitAction} className="mt-4">
            <input type="hidden" name="accountId" value={previewState.accountId ?? ""} />
            <input type="hidden" name="filename" value={previewState.filename ?? "estratto.csv"} />
            <input type="hidden" name="preview" value={JSON.stringify(preview)} />

            {commitState.status === "error" ? (
              <p className="mb-2 text-sm font-medium text-critical" role="alert">
                {tCommon("error")}
              </p>
            ) : null}

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={commitPending || preview.counts.fresh === 0}
            >
              {commitPending
                ? t("importing")
                : preview.counts.fresh === 0
                  ? t("nothingNew")
                  : t("importCount", { count: preview.counts.fresh })}
            </Button>
          </form>
        </Card>
      ) : null}
    </div>
    </div>
  );
}

function Row({
  label,
  value,
  muted,
  strong,
  indent,
}: {
  label: string;
  value: number;
  muted?: boolean;
  strong?: boolean;
  indent?: boolean;
}) {
  return (
    <div className={cn("flex justify-between gap-3", indent && "pl-3")}>
      <dt className={cn(muted ? "text-ink-muted" : "text-ink-secondary")}>{label}</dt>
      <dd className={cn("tabular", strong ? "font-bold text-ink" : "font-semibold text-ink-secondary")}>
        {value}
      </dd>
    </div>
  );
}
