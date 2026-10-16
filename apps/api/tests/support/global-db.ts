/**
 * Database dei test di integrazione: ricreato a ogni esecuzione e portato
 * all'ultima migrazione, cosi i test non toccano mai i dati di sviluppo.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { testDatabaseUrl } from "./test-env";

export default async function setup() {
  const url = testDatabaseUrl();
  const name = new URL(url).pathname.slice(1);
  const admin = postgres(`${url.slice(0, url.lastIndexOf("/"))}/postgres`, {
    max: 1,
    onnotice: () => {},
  });
  try {
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
    await admin.unsafe(`create database "${name}"`);
  } finally {
    await admin.end({ timeout: 5 });
  }

  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../src/db/migrations");
    await migrate(drizzle(client), { migrationsFolder: folder });
  } finally {
    await client.end({ timeout: 5 });
  }
}
