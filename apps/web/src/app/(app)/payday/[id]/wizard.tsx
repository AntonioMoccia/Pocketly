"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  closePaydayAction,
  deleteIncomeAction,
  markAllDoneAction,
  reopenPaydayAction,
  saveAllocationsAction,
  toggleAllocationAction,
} from "@/app/actions/payday";
import { idleState } from "@/lib/action-state";
import {
  AmountInput,
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Select,
  cn,
  pocketDot,
} from "@/components/ui";
import { GroupedPicker } from "@/components/grouped-picker";
import { ConfirmButton } from "@/components/confirm-button";
import type { BalanceAccount } from "../../accounts/balances-panel";
import { computeAllocation, type AllocationLineInput } from "@pocketly/domain/allocation";
import { formatMoney, parseAmountToCents, toMajor } from "@pocketly/domain/money";

type Line = {
  id: string;
  label: string;
  kind: "fixed" | "percent" | "remainder";
  envelopeId: string | null;
  plannedCents: number;
  actualCents: number | null;
  done: boolean;
  percentBps: number;
  percentBasis: "gross" | "remaining";
  priority: number;
  /** Conto da cui partono i soldi; null = quello dell'entrata. */
  sourceAccountId: string | null;
};

type Envelope = {
  id: string;
  name: string;
  kind: "real" | "virtual";
  color: number;
  accountId: string;
  accountName: string;
  mainAccountName: string;
};

export type PaydayView = {
  id: string;
  date: string;
  amountCents: number;
  currency: string;
  accountId: string | null;
  closed: boolean;
  unassignedCents: number;
  assignedCents: number;
  canClose: boolean;
  /** Conti da cui arrivano i soldi: piu di uno quando si accorpano entrate. */
  sources: { accountId: string; amountCents: number }[];
  lines: Line[];
};

/**
 * Dove stanno davvero i soldi: il Principale e i Pocket virtuali di un conto
 * sono il conto stesso, tra loro non c'e niente da spostare.
 */
function homeOf(accounts: BalanceAccount[]) {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  return (accountId: string) => {
    const account = byId.get(accountId);
    return account?.parentId && (account.isDefault || account.virtual) ? account.parentId : accountId;
  };
}

function nameOf(accounts: BalanceAccount[], envelopes: Envelope[]) {
  const names = new Map(accounts.map((account) => [account.id, account.name]));
  for (const envelope of envelopes) {
    if (!names.has(envelope.accountId)) names.set(envelope.accountId, envelope.accountName);
  }
  return (accountId: string | null) => (accountId ? (names.get(accountId) ?? "?") : "?");
}


export function PaydayWizard({
  step,
  payday,
  envelopes,
  accounts,
  locale,
  title,
  dateLabel,
  templateName = null,
  canWrite = true,
}: {
  step: number;
  payday: PaydayView;
  envelopes: Envelope[];
  accounts: BalanceAccount[];
  locale: string;
  title: string;
  dateLabel: string;
  /** Nome del modello applicato, per il titolo del passo 2. */
  templateName?: string | null;
  /** Il viewer guarda soltanto: niente modifiche, spunte, chiusura. Come nell'app. */
  canWrite?: boolean;
}) {
  const t = useTranslations("payday");
  const tCommon = useTranslations("common");
  // Passi: Ripartizione e Spostamenti. L'entrata si corregge dentro la
  // ripartizione; i saldi da aggiornare li ricorda la Home.
  const steps = [2, 3];
  const current = steps.includes(step) ? step : 2;
  const position = steps.indexOf(current) + 1;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-ink-muted">
          {t("stepOf", { current: position, total: steps.length })} · {dateLabel}
        </p>
        <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {current === 2 ? t("headline") : title}
        </h1>
      </header>

      <ol className={cn("grid gap-2", steps.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
        {steps.map((number, index) => {
          const done = number < current;
          const active = number === current;
          return (
            <li key={number}>
              <Link
                href={`/payday/${payday.id}?step=${number}`}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-card px-4 py-3 transition-colors",
                  active
                    ? "border-2 border-accent bg-surface-1"
                    : done
                      ? "bg-good-soft"
                      : "bg-surface-2",
                )}
              >
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                    active
                      ? "bg-accent text-white"
                      : done
                        ? "bg-good text-white"
                        : "bg-surface-1 text-ink-muted",
                  )}
                >
                  {done ? "✓" : index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs text-ink-muted">{t("stepLabel", { number: index + 1 })}</span>
                  <span className="block truncate text-sm font-semibold text-ink">
                    {t(`step${number}`)}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>

      {current === 2 ? (
        <>
          <AllocationStep
            payday={payday}
            envelopes={envelopes}
            accounts={accounts}
            locale={locale}
            templateName={templateName}
            canWrite={canWrite}
          />
          {payday.closed || !canWrite ? null : (
            <ConfirmButton
              action={deleteIncomeAction}
              label={t("deleteIncome")}
              question={tCommon("deleteQuestion")}
              confirmLabel={tCommon("delete")}
              cancelLabel={tCommon("cancel")}
            >
              <input type="hidden" name="incomeId" value={payday.id} />
            </ConfirmButton>
          )}
        </>
      ) : (
        <TransfersStep
          payday={payday}
          envelopes={envelopes}
          accounts={accounts}
          locale={locale}
          canWrite={canWrite}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Passo 2 — ripartizione
// ---------------------------------------------------------------------------

function AllocationStep({
  payday,
  envelopes,
  accounts,
  locale,
  templateName,
  canWrite,
}: {
  payday: PaydayView;
  envelopes: Envelope[];
  accounts: BalanceAccount[];
  locale: string;
  templateName: string | null;
  canWrite: boolean;
}) {
  const t = useTranslations("payday");
  const tCommon = useTranslations("common");
  const [state, action, pending] = useActionState(saveAllocationsAction, idleState);
  // Chiusa, o per un viewer, la ripartizione si guarda soltanto.
  const readOnly = payday.closed || !canWrite;

  const [lines, setLines] = useState<Line[]>(payday.lines);
  // L'importo si corregge qui: "resto" e "da assegnare" lo seguono a ogni tasto.
  const [amountText, setAmountText] = useState(plainAmount(payday.amountCents, payday.currency, locale));
  const parsedAmount = parseAmountToCents(amountText, payday.currency);
  const incomeCents = parsedAmount !== null && parsedAmount > 0 ? parsedAmount : payday.amountCents;
  const envelopeById = useMemo(
    () => new Map(envelopes.map((envelope) => [envelope.id, envelope])),
    [envelopes],
  );

  // Il piano si ricalcola a ogni tasto: "da assegnare" deve rispondere subito,
  // altrimenti non e un controllo ma un referto.
  const plan = useMemo(() => {
    const inputs: AllocationLineInput[] = lines.map((line) => ({
      id: line.id,
      label: line.label,
      kind: line.kind,
      envelopeId: line.envelopeId,
      amountCents: line.plannedCents,
      percentBps: line.percentBps,
      percentBasis: line.percentBasis,
      priority: line.priority,
    }));
    return computeAllocation(incomeCents, inputs);
  }, [lines, incomeCents]);

  const unassigned = plan.unassignedCents;

  function update(id: string, patch: Partial<Line>) {
    setLines((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function addLine() {
    setLines((rows) => [
      ...rows,
      {
        id: crypto.randomUUID(),
        label: "",
        kind: "fixed",
        envelopeId: envelopes[0]?.id ?? null,
        plannedCents: 0,
        actualCents: null,
        done: false,
        percentBps: 0,
        percentBasis: "gross",
        priority: rows.length + 1,
        sourceAccountId: null,
      },
    ]);
  }
  const multiSource = payday.sources.length > 1;
  const accountName = nameOf(accounts, envelopes);

  return (
    <form action={action} className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
      <input type="hidden" name="incomeId" value={payday.id} />

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-ink">
            {templateName ? t("templateTitle", { name: templateName }) : t("linesTitle")}
          </h2>
          {readOnly ? null : (
            <Button type="button" variant="secondary" size="sm" onClick={addLine}>
              + {t("addLine")}
            </Button>
          )}
        </div>

        <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1.7fr)_7rem_auto] gap-3 px-2 pb-2 text-xs font-semibold text-ink-muted sm:grid">
          <span>{t("lineLabel")}</span>
          <span>{t("lineDestination")}</span>
          <span>{t("lineKind")}</span>
          <span className="text-right">{tCommon("amount")}</span>
        </div>

        {/* Chiusa o per un viewer, la ripartizione si guarda soltanto: l'API rifiuta le modifiche. */}
        <fieldset disabled={readOnly} className="contents">
        <ul className="space-y-2">
          {lines.map((line, index) => {
            const planned =
              plan.lines.find((row) => row.id === line.id)?.plannedCents ?? line.plannedCents;
            const envelope = line.envelopeId ? envelopeById.get(line.envelopeId) : undefined;
            const isRemainder = line.kind === "remainder";

            return (
              <li
                key={line.id}
                className={cn(
                  "grid grid-cols-1 gap-2 rounded-chip px-2 py-2.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.7fr)_7rem_auto] sm:items-center",
                  isRemainder ? "bg-good-soft" : index % 2 === 0 ? "bg-surface-2/60" : null,
                )}
              >
                <div className="flex items-center gap-2">
                  {envelope ? (
                    <span
                      aria-hidden="true"
                      className={cn("size-2.5 shrink-0 rounded-full", pocketDot(envelope.color))}
                    />
                  ) : null}
                  <Input
                    name={`line.${index}.label`}
                    value={line.label}
                    onChange={(event) => update(line.id, { label: event.target.value })}
                    placeholder={t("lineLabelPlaceholder")}
                    className="h-10 border-transparent bg-transparent px-1 font-semibold"
                  />
                </div>

                <GroupedPicker
                  name={`line.${index}.envelopeId`}
                  value={line.envelopeId}
                  onChange={(envelopeId) => update(line.id, { envelopeId })}
                  options={envelopes}
                  placeholder={t("chooseEnvelope")}
                  className="h-10 border-transparent bg-transparent text-sm"
                  aria-label={t("lineDestination")}
                />

                <Select
                  name={`line.${index}.kind`}
                  value={line.kind}
                  onChange={(event) =>
                    update(line.id, { kind: event.target.value as Line["kind"] })
                  }
                  className="h-10 border-transparent bg-transparent text-sm"
                  aria-label={t("lineKind")}
                >
                  <option value="fixed">{t("kindsLine.fixed")}</option>
                  <option value="percent">{t("kindsLine.percent")}</option>
                  <option value="remainder">{t("kindsLine.remainder")}</option>
                </Select>

                <div className="flex items-center justify-end gap-2">
                  {line.kind === "percent" ? (
                    <>
                      <Input
                        name={`line.${index}.percent`}
                        inputMode="decimal"
                        value={String(line.percentBps / 100)}
                        onChange={(event) =>
                          update(line.id, {
                            percentBps: Math.round(
                              (Number(event.target.value.replace(",", ".")) || 0) * 100,
                            ),
                          })
                        }
                        className="tabular h-10 w-20 text-right"
                        aria-label={t("percent")}
                      />
                      <span className="text-sm text-ink-muted">%</span>
                    </>
                  ) : line.kind === "remainder" ? (
                    <>
                      <span className="tabular font-bold text-good">
                        {formatMoney(planned, payday.currency, locale, { compact: true })}
                      </span>
                      <input
                        type="hidden"
                        name={`line.${index}.amount`}
                        value={plainAmount(planned, payday.currency, locale)}
                      />
                    </>
                  ) : (
                    <AmountInput
                      name={`line.${index}.amount`}
                      value={plainAmount(line.plannedCents, payday.currency, locale)}
                      onChange={(event) =>
                        update(line.id, {
                          plannedCents:
                            parseAmountToCents(event.target.value, payday.currency) ?? 0,
                        })
                      }
                      className="h-10 w-28"
                      aria-label={tCommon("amount")}
                    />
                  )}

                  {readOnly ? null : (
                    <button
                      type="button"
                      onClick={() => setLines((rows) => rows.filter((row) => row.id !== line.id))}
                      className="rounded-lg px-1.5 py-1 text-ink-muted hover:text-critical"
                      aria-label={tCommon("delete")}
                    >
                      ×
                    </button>
                  )}
                </div>

                <input type="hidden" name={`line.${index}.id`} value={line.id} />
                <input
                  type="hidden"
                  name={`line.${index}.percentBasis`}
                  value={line.percentBasis}
                />
                <input type="hidden" name={`line.${index}.priority`} value={index + 1} />
                {line.kind !== "percent" ? null : (
                  <input
                    type="hidden"
                    name={`line.${index}.amount`}
                    value="0"
                  />
                )}
                {multiSource ? (
                  // Entrate da piu conti: ogni riga dice da dove partono i soldi.
                  <label className="flex items-center gap-2 px-1 text-xs text-ink-muted sm:col-span-4">
                    <span className="shrink-0">{t("sourceLabel")}</span>
                    <Select
                      name={`line.${index}.sourceAccountId`}
                      value={line.sourceAccountId ?? ""}
                      onChange={(event) => update(line.id, { sourceAccountId: event.target.value || null })}
                      className="h-8 w-auto min-w-40 border-transparent bg-transparent text-xs"
                    >
                      <option value="">{t("sourceAuto")}</option>
                      {payday.sources.map((source) => (
                        <option key={source.accountId} value={source.accountId}>
                          {accountName(source.accountId)}
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : null}
              </li>
            );
          })}
        </ul>
        </fieldset>

        {lines.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-muted">{t("noLines")}</p>
        ) : null}
      </Card>

      <div className="space-y-4 lg:sticky lg:top-20">
        <Card className="p-5">
          <dl className="space-y-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink-secondary">
                <label htmlFor="income-amount">{t("income")}</label>
              </dt>
              <dd>
                {/* L'importo si corregge qui: la riga "resto" si ricalcola. */}
                <AmountInput
                  id="income-amount"
                  name="amount"
                  value={amountText}
                  onChange={(event) => setAmountText(event.target.value)}
                  disabled={readOnly}
                  aria-invalid={parsedAmount === null || parsedAmount <= 0}
                  className="h-9 w-32"
                />
              </dd>
            </div>
            {readOnly ? null : (
              <p className="text-xs text-ink-muted">{t("amountChangeHint")}</p>
            )}
            {multiSource ? (
              <div className="rounded-chip bg-surface-2 px-3 py-2 text-xs">
                <p className="font-semibold text-ink-secondary">{t("sourcesTitle")}</p>
                <ul className="mt-1 space-y-0.5">
                  {payday.sources.map((source) => (
                    <li key={source.accountId} className="flex justify-between gap-3">
                      <span className="truncate text-ink-muted">{accountName(source.accountId)}</span>
                      <span className="tabular font-semibold text-ink">
                        {formatMoney(source.amountCents, payday.currency, locale, { compact: true })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="flex justify-between gap-3">
              <dt className="text-ink-secondary">{t("assigned")}</dt>
              <dd className="tabular font-semibold text-ink">
                {formatMoney(plan.assignedCents, payday.currency, locale, { compact: true })}
              </dd>
            </div>
          </dl>

          <div className="mt-4 border-t border-border pt-4 text-center">
            <p className="text-sm text-ink-secondary">{t("unassigned")}</p>
            <p
              className={cn(
                "tabular mt-1 text-4xl font-extrabold",
                unassigned === 0 ? "text-good" : "text-critical",
              )}
            >
              {formatMoney(unassigned, payday.currency, locale, { compact: true })}
            </p>
            {unassigned === 0 ? (
              <Badge tone="good" className="mt-2">
                {t("everyEuroPlaced")}
              </Badge>
            ) : (
              <p className="mt-2 text-xs text-critical">
                {unassigned > 0 ? t("stillToAssign") : t("overAssigned")}
              </p>
            )}
          </div>

          {state.status === "error" ? (
            <p className="mt-3 text-sm font-medium text-critical" role="alert">
              {t("saveFailed")}
            </p>
          ) : null}
          {state.status === "success" ? (
            <p className="mt-3 text-sm font-medium text-good" role="status">
              {tCommon("saved")}
            </p>
          ) : null}

          {readOnly ? (
            <Link
              href={`/payday/${payday.id}?step=3`}
              className="mt-4 flex h-12 w-full items-center justify-center rounded-full bg-accent font-semibold text-white hover:bg-accent-hover"
            >
              {t("goToTransfers")}
            </Link>
          ) : (
            <>
              <Button type="submit" name="next" value="3" size="lg" className="mt-4 w-full" disabled={pending}>
                {pending ? tCommon("saving") : t("goToTransfers")}
              </Button>
              <Button type="submit" variant="ghost" className="mt-1 w-full" disabled={pending}>
                {tCommon("save")}
              </Button>
            </>
          )}
        </Card>

        <TransferSummary
          payday={payday}
          amountCents={incomeCents}
          lines={lines}
          envelopes={envelopes}
          accounts={accounts}
          locale={locale}
        />
      </div>
    </form>
  );
}

/**
 * Bonifici aggregati per coppia di conti: quello che conta per fare i bonifici
 * non e la riga del budget ma quanto va spostato da una banca all'altra.
 */
function TransferSummary({
  payday,
  amountCents,
  lines,
  envelopes,
  accounts,
  locale,
}: {
  payday: PaydayView;
  /** L'importo come lo sta scrivendo l'utente. */
  amountCents: number;
  lines: Line[];
  envelopes: Envelope[];
  accounts: BalanceAccount[];
  locale: string;
}) {
  const t = useTranslations("payday");
  const envelopeById = new Map(envelopes.map((envelope) => [envelope.id, envelope]));
  const home = homeOf(accounts);
  const accountName = nameOf(accounts, envelopes);

  const plan = computeAllocation(
    amountCents,
    lines.map((line) => ({
      id: line.id,
      label: line.label,
      kind: line.kind,
      envelopeId: line.envelopeId,
      amountCents: line.plannedCents,
      percentBps: line.percentBps,
      percentBasis: line.percentBasis,
      priority: line.priority,
    })),
  );
  const sourceById = new Map(lines.map((line) => [line.id, line.sourceAccountId]));

  // Un movimento per coppia di conti: quello che conta per spostare i soldi
  // non e la riga del budget ma quanto va da una banca all'altra.
  const groups = new Map<string, { from: string | null; to: string; amount: number }>();
  for (const line of plan.lines) {
    if (!line.envelopeId || line.plannedCents === 0) continue;
    const envelope = envelopeById.get(line.envelopeId);
    if (!envelope) continue;
    const sourceId = sourceById.get(line.id) ?? payday.accountId;
    const from = sourceId ? home(sourceId) : null;
    const to = home(envelope.accountId);
    const key = `${from ?? "?"}>${to}`;
    const group = groups.get(key) ?? { from, to, amount: 0 };
    group.amount += line.plannedCents;
    groups.set(key, group);
  }

  if (groups.size === 0) return null;

  // Una riga parte da un conto solo: se le righe non tornano con quanto
  // arriva su ogni conto, lo si dice, cosi l'avanzo non resta fermo li.
  const mismatches =
    payday.sources.length > 1
      ? payday.sources.flatMap((source) => {
          const used = plan.lines
            .filter((line) => (sourceById.get(line.id) ?? payday.accountId) === source.accountId)
            .reduce((total, line) => total + line.plannedCents, 0);
          return used === source.amountCents ? [] : [{ accountId: source.accountId, used, amount: source.amountCents }];
        })
      : [];

  return (
    <Card tone="accent" className="p-5">
      <h3 className="font-bold text-ink">{t("transfersToDo")}</h3>
      <ul className="mt-3 space-y-2 text-sm">
        {[...groups.entries()].map(([key, group]) => (
          <li key={key} className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate text-ink-secondary">
              {group.from === group.to
                ? t("staysOn", { account: accountName(group.to) })
                : `${group.from ? `${accountName(group.from)} → ` : ""}${accountName(group.to)}`}
            </span>
            <span className="tabular shrink-0 font-bold text-ink">
              {formatMoney(group.amount, payday.currency, locale, { compact: true })}
            </span>
          </li>
        ))}
      </ul>
      {mismatches.length > 0 ? (
        <ul className="mt-3 space-y-1 border-t border-border pt-3 text-xs text-ink-secondary">
          {mismatches.map((item) => (
            <li key={item.accountId}>
              {t("sourceMismatch", {
                account: accountName(item.accountId),
                used: formatMoney(item.used, payday.currency, locale, { compact: true }),
                amount: formatMoney(item.amount, payday.currency, locale, { compact: true }),
              })}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Passo 3 — bonifici
// ---------------------------------------------------------------------------

function TransfersStep({
  payday,
  envelopes,
  accounts,
  locale,
  canWrite,
}: {
  payday: PaydayView;
  envelopes: Envelope[];
  accounts: BalanceAccount[];
  locale: string;
  canWrite: boolean;
}) {
  const t = useTranslations("payday");
  const envelopeById = new Map(envelopes.map((envelope) => [envelope.id, envelope]));
  const home = homeOf(accounts);
  const accountName = nameOf(accounts, envelopes);
  const pending = payday.lines.filter((line) => line.plannedCents !== 0 && !line.done).length;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:items-start">
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-ink">{t("checklist")}</h2>
            <p className="mt-0.5 text-sm text-ink-secondary">{t("checklistHelp")}</p>
          </div>
          {canWrite ? (
            <form action={markAllDoneAction}>
              <input type="hidden" name="incomeId" value={payday.id} />
              <input type="hidden" name="done" value={pending > 0 ? "true" : "false"} />
              <Button type="submit" variant="secondary" size="sm">
                {pending > 0 ? t("markAllDone") : t("unmarkAll")}
              </Button>
            </form>
          ) : null}
        </div>

        <ul className="divide-y divide-border">
          {payday.lines
            .filter((line) => line.plannedCents !== 0)
            .map((line) => {
              const envelope = line.envelopeId ? envelopeById.get(line.envelopeId) : undefined;
              const sourceId = line.sourceAccountId ?? payday.accountId;
              // Da dove partono i soldi, solo quando c'e davvero da spostarli.
              const from =
                envelope && sourceId && home(sourceId) !== home(envelope.accountId)
                  ? `${accountName(home(sourceId))} → `
                  : "";
              return (
                <li key={line.id} className="flex items-center gap-3 py-3">
                  <form action={toggleAllocationAction} className="flex min-w-0 flex-1 items-center gap-3">
                    <input type="hidden" name="allocationId" value={line.id} />
                    <input type="hidden" name="incomeId" value={payday.id} />
                    <input type="hidden" name="done" value={line.done ? "false" : "true"} />
                    <button
                      type="submit"
                      // Il viewer vede le spunte ma non le cambia.
                      disabled={!canWrite}
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                        line.done
                          ? "border-good bg-good text-white"
                          : "border-border-strong text-transparent enabled:hover:border-accent",
                      )}
                      aria-label={line.done ? t("markUndone") : t("markDone")}
                    >
                      ✓
                    </button>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-ink">{line.label}</span>
                      <span className="block truncate text-xs text-ink-muted">
                        {envelope
                          ? from +
                            (envelope.name === envelope.mainAccountName
                              ? envelope.name
                              : `${envelope.mainAccountName} · ${envelope.name}`)
                          : t("noEnvelope")}
                      </span>
                    </span>
                  </form>
                  <span className="tabular shrink-0 font-bold text-ink">
                    {formatMoney(line.plannedCents, payday.currency, locale, { compact: true })}
                  </span>
                </li>
              );
            })}
        </ul>
      </Card>

      <div className="space-y-4 lg:sticky lg:top-20">
        <Card className="p-5">
          <p className="text-sm text-ink-secondary">{t("transfersDone")}</p>
          <p className="tabular mt-1 text-3xl font-extrabold text-ink">
            {payday.lines.filter((line) => line.done).length} /{" "}
            {payday.lines.filter((line) => line.plannedCents !== 0).length}
          </p>
          <Link
            href={`/payday/${payday.id}?step=2`}
            className="mt-4 flex h-11 w-full items-center justify-center rounded-full bg-surface-2 font-semibold text-ink"
          >
            {t("backToAllocation")}
          </Link>
        </Card>
        <CloseCard payday={payday} locale={locale} canWrite={canWrite} />
      </div>
    </div>
  );
}

/** Chiusura e riapertura, sotto la checklist degli spostamenti. */
function CloseCard({
  payday,
  locale,
  className,
  canWrite,
}: {
  payday: PaydayView;
  locale: string;
  className?: string;
  /** Il viewer vede lo stato, senza chiudere ne riaprire. */
  canWrite: boolean;
}) {
  const t = useTranslations("payday");
  const [state, action, pending] = useActionState(closePaydayAction, idleState);

  const blocked = payday.lines.filter((line) => line.plannedCents !== 0 && !line.done).length;

  return (
    <Card className={cn("p-5", className)}>
      {payday.closed ? (
        <>
          <Badge tone="good">{t("closed")}</Badge>
          <p className="mt-3 text-sm text-ink-secondary">{t("closedDesc")}</p>
          {canWrite ? (
            <form action={reopenPaydayAction} className="mt-4">
              <input type="hidden" name="incomeId" value={payday.id} />
              <Button type="submit" variant="outline" className="w-full">
                {t("reopen")}
              </Button>
            </form>
          ) : null}
        </>
      ) : (
        <form action={action}>
          <input type="hidden" name="incomeId" value={payday.id} />

          <p className="text-sm text-ink-secondary">{t("unassigned")}</p>
          <p
            className={cn(
              "tabular mt-1 text-3xl font-extrabold",
              payday.unassignedCents === 0 ? "text-good" : "text-critical",
            )}
          >
            {formatMoney(payday.unassignedCents, payday.currency, locale, { compact: true })}
          </p>

          {blocked > 0 ? (
            <p className="mt-3 text-sm text-ink-secondary">
              {t("reasonNotDone", { count: blocked })}
            </p>
          ) : null}

          {state.status === "error" ? (
            <p className="mt-3 text-sm font-medium text-critical" role="alert">
              {state.messageKey === "payday.mustBeZero"
                ? t("mustBeZero")
                : t("reasonNotDone", { count: blocked })}
            </p>
          ) : null}

          {canWrite ? (
            <Button
              type="submit"
              size="lg"
              className="mt-4 w-full"
              disabled={pending || !payday.canClose}
            >
              {pending ? t("closing") : t("close")}
            </Button>
          ) : null}

          {canWrite && !payday.canClose ? (
            <p className="mt-2 text-center text-xs text-ink-muted">{t("closeBlocked")}</p>
          ) : null}
        </form>
      )}
    </Card>
  );
}

/** Valore per i campi modificabili: numero semplice, senza valuta. */
function plainAmount(cents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(toMajor(cents, currency));
}

export { Checkbox };
