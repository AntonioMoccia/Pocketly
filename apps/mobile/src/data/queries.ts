/**
 * Dati dell'app: le stesse letture del sito (`apps/web/src/data`), come hook
 * di React Query. I tipi vengono dal livello dati dell'API, come sul sito:
 * se l'API cambia una forma, l'app non compila finche non si adegua.
 *
 * Le date viaggiano in JSON come stringhe: i tipi `Wire` lo dicono.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AccountWithBalance } from "@api/data/accounts";
import type { BankAccountView, BankConnectionView } from "@api/data/bank";
import type { Aspsp } from "@api/bank/provider";
import type { CategoryRow } from "@api/data/categories";
import type {
  AccountCheck,
  EnvelopeRow,
  coverageFor as serverCoverageFor,
  envelopeTransactions as serverEnvelopeTransactions,
} from "@api/data/envelopes";
import type { GoalWithProgress } from "@api/data/goals";
import type { MemberRow } from "@api/data/household";
import type {
  ImportPreview,
  ImportResult,
  listImportBatches as serverListImportBatches,
} from "@api/data/import";
import type { InvestmentAccount } from "@api/data/investments";
import type { NetWorthNow, SnapshotRow } from "@api/data/networth";
import type { listIncomes as serverListIncomes, Payday } from "@api/data/payday";
import type { TemplateSummary, TemplateWithLines } from "@api/data/templates";
import type {
  TransactionFilter,
  TransactionRow,
  listTransferTodos as serverListTransferTodos,
  ruleSuggestionFor as serverRuleSuggestionFor,
} from "@api/data/transactions";
import type { SessionInfo } from "@api/modules/auth/session-info";
import type { RateMap } from "@pocketly/domain/fx";
import type { Rule } from "@pocketly/domain/rules";
import type { TodoItem } from "@pocketly/domain/todo";
import { api } from "@/lib/api";

type Wire<T> = {
  [K in keyof T]: T[K] extends Date | null ? string | null : T[K] extends Date ? string : T[K];
};

export type {
  AccountCheck,
  AccountWithBalance,
  CategoryRow,
  EnvelopeRow,
  GoalWithProgress,
  ImportPreview,
  ImportResult,
  InvestmentAccount,
  MemberRow,
  NetWorthNow,
  Rule,
  SessionInfo,
  SnapshotRow,
  TemplateSummary,
  TemplateWithLines,
  TodoItem,
  TransactionFilter,
  TransactionRow,
};

export type PaydayRow = Wire<Payday>;
export type IncomeSummary = Wire<Awaited<ReturnType<typeof serverListIncomes>>[number]>;
export type Coverage = Awaited<ReturnType<typeof serverCoverageFor>>;
export type EnvelopeTransaction = Awaited<ReturnType<typeof serverEnvelopeTransactions>>[number];
export type TransferTodo = Wire<Awaited<ReturnType<typeof serverListTransferTodos>>[number]>;
export type RuleSuggestion = Awaited<ReturnType<typeof serverRuleSuggestionFor>>;
export type ImportBatch = Wire<Awaited<ReturnType<typeof serverListImportBatches>>[number]>;
export type BankAccountRow = Wire<BankAccountView>;
export type BankConnectionRow = Omit<Wire<BankConnectionView>, "accounts"> & {
  accounts: BankAccountRow[];
};
export type InviteRow = {
  id: string;
  role: MemberRow["role"];
  email: string | null;
  expiresAt: string;
  createdAt: string;
};
export type BalanceRow = {
  id: string;
  date: string;
  amount: number;
  currency: string;
  source: string;
  note: string | null;
};
export type Institution = { id: string; name: string; country: string | null; provider: string };

type Query = Record<string, string | number | boolean | null | undefined>;

/** Lettura semplice: la chiave e il percorso con i suoi parametri. */
function useGet<T>(path: string | null, query?: Query) {
  return useQuery({
    queryKey: [path, query ?? null],
    // React Query non accetta `undefined`: una risposta vuota (204) diventa null.
    queryFn: async () => ((await api.get<T>(path!, query)) ?? null) as T,
    enabled: path !== null,
  });
}

const id = encodeURIComponent;

export const useTodo = () => useGet<TodoItem[]>("/todo");
export const useAccounts = (options: { includeArchived?: boolean } = {}) =>
  useGet<AccountWithBalance[]>("/accounts", options);
export const useAccount = (accountId: string) =>
  useGet<AccountWithBalance>(`/accounts/${id(accountId)}`);
export const useAccountHistory = (accountId: string) =>
  useGet<BalanceRow[]>(`/accounts/${id(accountId)}/history`);
export const useInstitutions = () => useGet<Institution[]>("/institutions");

export const useNetWorth = (baseCurrency: string) =>
  useGet<NetWorthNow>("/networth/current", { baseCurrency });
export const useNetWorthHistory = (months: number) =>
  useGet<SnapshotRow[]>("/networth/history", { months });
export const usePreviousSnapshot = (before: string) =>
  useGet<SnapshotRow | null>("/networth/previous", { before });

export const useRates = (date: string) => useGet<RateMap>("/fx/rates", { date });
export const useConsistency = () => useGet<AccountCheck[]>("/envelopes/consistency");

export const useEnvelopes = (month?: string) => useGet<EnvelopeRow[]>("/envelopes", { month });
export const useEnvelope = (envelopeId: string, month?: string) =>
  useGet<EnvelopeRow>(`/envelopes/${id(envelopeId)}`, { month });
export const useCoverage = (envelopeId: string, enabled: boolean, month?: string) =>
  useGet<Coverage>(enabled ? `/envelopes/${id(envelopeId)}/coverage` : null, { month });
export const useEnvelopeTransactions = (envelopeId: string, month: string) =>
  useGet<EnvelopeTransaction[]>(`/envelopes/${id(envelopeId)}/transactions`, { month });

export const useTransactions = (filter: TransactionFilter = {}) =>
  useGet<TransactionRow[]>("/transactions", filter as Query);
/** Con `null` non legge nulla: serve alle schermate dove il movimento e facoltativo. */
export const useTransaction = (transactionId: string | null) =>
  useGet<TransactionRow>(transactionId ? `/transactions/${id(transactionId)}` : null);
export const useTransferTodos = () => useGet<TransferTodo[]>("/transfer-todos", { status: "todo" });
export const useUncategorizedCount = () =>
  useGet<{ count: number }>("/transactions/uncategorized-count");
export const useCategorizationRate = (month: string) =>
  useGet<{ total: number; categorized: number; ratio: number }>(
    "/transactions/categorization-rate",
    { month },
  );
/** Regola proposta per la categoria scelta; null se il movimento e gia categorizzato. */
export const useRuleSuggestion = (
  transactionId: string,
  categoryId: string | null,
  envelopeId: string | null,
) =>
  useGet<{ suggestion: RuleSuggestion }>(
    categoryId ? `/transactions/${id(transactionId)}/rule-suggestion` : null,
    { categoryId, envelopeId },
  );
export const useRules = () => useGet<Rule[]>("/rules");
export const useCategories = () => useGet<CategoryRow[]>("/categories");

export const useOpenPayday = () => useGet<PaydayRow | null>("/payday/open");
export const usePayday = (incomeId: string) => useGet<PaydayRow>(`/payday/${id(incomeId)}`);
export const useIncomes = (limit?: number) => useGet<IncomeSummary[]>("/payday/incomes", { limit });

export const useTemplates = () => useGet<TemplateSummary[]>("/templates");
export const useTemplate = (templateId: string) =>
  useGet<TemplateWithLines>(`/templates/${id(templateId)}`);

export const useGoals = (includeArchived?: boolean) =>
  useGet<GoalWithProgress[]>("/goals", { includeArchived });
export const useInvestments = () => useGet<InvestmentAccount[]>("/investments");

export const useBankStatus = () => useGet<{ enabled: boolean }>("/bank/status");
export const useBankInstitutions = (country: string | null) =>
  useGet<Aspsp[]>(country ? "/bank/aspsps" : null, { country });
export const useBankConnections = () => useGet<BankConnectionRow[]>("/bank/connections");
export const useBankConnection = (connectionId: string) =>
  useGet<BankConnectionRow>(`/bank/connections/${id(connectionId)}`);

export const useMembers = () => useGet<MemberRow[]>("/household/members");
export const useInvites = (enabled: boolean) =>
  useGet<InviteRow[]>(enabled ? "/household/invites" : null);
export const useSessions = () => useGet<SessionInfo[]>("/me/sessions");
export const useImportBatches = () => useGet<ImportBatch[]>("/imports");

/**
 * Scrittura: dopo una modifica riuscita si rileggono tutti i dati. Sono pochi
 * e legati fra loro (un movimento cambia buste, saldi e "Da fare"): rileggere
 * tutto e il modo piu semplice di non mostrare mai numeri vecchi.
 */
export function useAction<TInput, TResult = unknown>(run: (input: TInput) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => client.invalidateQueries(),
  });
}

/** "Tira per aggiornare" di una schermata con piu letture. */
export function useRefreshAll() {
  const client = useQueryClient();
  return () => client.invalidateQueries();
}
