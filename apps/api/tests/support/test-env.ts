/**
 * Indirizzo del database di test: API_TEST_DATABASE_URL, oppure quello di
 * sviluppo con il nome `pocketly_api_test`. Non e mai il database vero.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function testDatabaseUrl(): string {
  const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../../.env");
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  if (process.env.API_TEST_DATABASE_URL) return process.env.API_TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL ?? "postgres://pocketly:pocketly@localhost:5432/pocketly";
  const url = new URL(base);
  url.pathname = "/pocketly_api_test";
  return url.toString();
}
