/**
 * Collegamento bancario letto dall'API. Le date arrivano come stringhe nel
 * JSON e qui restano tali: le pagine le formattano.
 */
import { api, ApiError } from "@/lib/api";
import type { BankAccountView, BankConnectionView } from "@api/data/bank";
import type { Aspsp } from "@api/bank/provider";

type Wire<T> = {
  [K in keyof T]: T[K] extends Date | null ? string | null : T[K] extends Date ? string : T[K];
};

export type BankAccountRow = Wire<BankAccountView>;
export type BankConnectionRow = Omit<Wire<BankConnectionView>, "accounts"> & {
  accounts: BankAccountRow[];
};
export type { Aspsp };

export async function bankEnabled(): Promise<boolean> {
  const { enabled } = await api.get<{ enabled: boolean }>("/bank/status");
  return enabled;
}

export function listBankConnections(): Promise<BankConnectionRow[]> {
  return api.get<BankConnectionRow[]>("/bank/connections");
}

export async function getBankConnection(id: string): Promise<BankConnectionRow | null> {
  try {
    return await api.get<BankConnectionRow>(`/bank/connections/${encodeURIComponent(id)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function listAspsps(country = "IT"): Promise<Aspsp[]> {
  return api.get<Aspsp[]>("/bank/aspsps", { country });
}
