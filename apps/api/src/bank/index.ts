/**
 * Provider bancario configurato, o null se il collegamento e spento.
 */
import { bankConfig } from "./config";
import { EnableBankingProvider } from "./enable-banking";
import type { BankProvider } from "./provider";

let cached: BankProvider | null | undefined;

export function getBankProvider(): BankProvider | null {
  if (cached !== undefined) return cached;
  const config = bankConfig();
  cached = config ? new EnableBankingProvider(config) : null;
  return cached;
}

export function isBankEnabled(): boolean {
  return getBankProvider() !== null;
}

export { BankProviderError } from "./provider";
export type { Aspsp, BankProvider, PsuContext } from "./provider";
