/**
 * Ripristino di un backup JSON (F1.14): il contrario dell'export.
 *
 * Sostituisce tutti i dati dell'household con quelli del file; membri,
 * accessi e inviti restano. Ogni riga riceve un id nuovo e i riferimenti
 * vengono riscritti di conseguenza: lo stesso backup si puo caricare anche in
 * un altro household o su un'altra istanza senza scontrarsi con gli id
 * esistenti. Tutto avviene in una transazione: o entra il backup intero, o
 * resta tutto com'era.
 */
import { eq, getTableColumns, type Table } from "drizzle-orm";
import { db } from "@api/db";
import {
  accounts,
  bankConnections,
  allocationTemplateLines,
  allocationTemplates,
  allocations,
  balanceSnapshots,
  categories,
  contributions,
  envelopeMoves,
  envelopes,
  goalAccounts,
  goals,
  householdMembers,
  households,
  importBatches,
  importProfiles,
  incomeEvents,
  institutions,
  monthCloses,
  netWorthSnapshots,
  rules,
  transactions,
  transferTodos,
} from "@api/db/schema";
import { DomainError } from "@pocketly/domain/errors";
import { revokeAllConnections } from "./bank";

type Row = Record<string, unknown>;

/**
 * Ordine di inserimento: ogni tabella dopo quelle a cui punta. La chiave e
 * quella dell'export.
 */
const TABLES: [key: string, table: Table][] = [
  ["institutions", institutions],
  ["accounts", accounts],
  ["balanceSnapshots", balanceSnapshots],
  ["envelopes", envelopes],
  ["categories", categories],
  ["allocationTemplates", allocationTemplates],
  ["allocationTemplateLines", allocationTemplateLines],
  ["incomeEvents", incomeEvents],
  ["allocations", allocations],
  ["goals", goals],
  ["goalAccounts", goalAccounts],
  ["contributions", contributions],
  ["netWorthSnapshots", netWorthSnapshots],
  ["rules", rules],
  ["transactions", transactions],
  ["envelopeMoves", envelopeMoves],
  ["transferTodos", transferTodos],
];

/** Colonne che puntano a un utente: valgono solo se e ancora membro. */
const USER_COLUMNS = new Set(["createdBy", "ownerUserId", "closedBy"]);

export type RestoreSummary = Record<string, number>;

export async function restoreBackup(householdId: string, payload: unknown): Promise<RestoreSummary> {
  if (!isRow(payload) || payload.version !== 1 || !isRow(payload.household)) {
    throw new DomainError("backupInvalid");
  }
  const data = payload;

  const rowsOf = (key: string): Row[] => {
    const value = data[key];
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(isRow)) throw new DomainError("backupInvalid");
    return value;
  };

  // Id nuovi per ogni riga, calcolati prima di scrivere: cosi anche i
  // riferimenti "in avanti" (una riga che punta a una tabella successiva)
  // trovano la loro destinazione.
  const ids = new Map<string, string>();
  for (const [key] of TABLES) {
    for (const row of rowsOf(key)) {
      if (typeof row.id === "string") ids.set(row.id, crypto.randomUUID());
    }
  }

  const members = await db
    .select({ userId: householdMembers.userId })
    .from(householdMembers)
    .where(eq(householdMembers.householdId, householdId));
  const memberIds = new Set(members.map((member) => member.userId));

  const summary: RestoreSummary = {};

  // Le connessioni bancarie non sopravvivono al ripristino: prima si revocano
  // presso la banca, perche il consenso non resti aperto senza piu un modo
  // per chiuderlo.
  await revokeAllConnections(householdId);

  await db.transaction(async (tx) => {
    // Prima si svuota, dalle foglie verso le radici. I collegamenti
    // obiettivo-conto spariscono a cascata con gli obiettivi.
    // Le connessioni bancarie non sono nel backup (la sessione e cifrata con
    // la chiave di questa istanza): dopo il ripristino si ricollega la banca.
    await tx.delete(bankConnections).where(eq(bankConnections.householdId, householdId));

    for (const table of [
      transferTodos,
      envelopeMoves,
      transactions,
      rules,
      netWorthSnapshots,
      contributions,
      goals,
      allocations,
      incomeEvents,
      allocationTemplateLines,
      allocationTemplates,
      categories,
      monthCloses,
      importBatches,
      importProfiles,
      envelopes,
      balanceSnapshots,
      accounts,
      institutions,
    ] as const) {
      await tx.delete(table).where(eq(table.householdId, householdId));
    }

    const household = data.household as Row;
    await tx
      .update(households)
      .set({
        ...(typeof household.name === "string" ? { name: household.name } : {}),
        ...(typeof household.baseCurrency === "string"
          ? { baseCurrency: household.baseCurrency }
          : {}),
        ...(typeof household.timezone === "string" ? { timezone: household.timezone } : {}),
      })
      .where(eq(households.id, householdId));

    for (const [key, table] of TABLES) {
      const columns = getTableColumns(table);
      const rows = parentsFirst(rowsOf(key)).map((row) =>
        remap(row, columns, householdId, ids, memberIds),
      );
      summary[key] = rows.length;
      // A blocchi: Postgres ha un limite di parametri per istruzione.
      for (let start = 0; start < rows.length; start += 500) {
        await tx.insert(table).values(rows.slice(start, start + 500));
      }
    }
  });

  return summary;
}

/** Riscrive una riga per l'household di destinazione. */
function remap(
  row: Row,
  columns: ReturnType<typeof getTableColumns>,
  householdId: string,
  ids: Map<string, string>,
  memberIds: Set<string>,
): Row {
  const out: Row = {};
  for (const [name, column] of Object.entries(columns)) {
    if (!(name in row)) continue;
    const value = row[name];

    if (name === "householdId") {
      out[name] = householdId;
    } else if (USER_COLUMNS.has(name)) {
      out[name] = typeof value === "string" && memberIds.has(value) ? value : null;
    } else if (column.columnType === "PgUUID") {
      // Un riferimento a qualcosa che il backup non contiene (un import
      // batch, per esempio) diventa vuoto; se la colonna non lo ammette, il
      // file e incompleto.
      const mapped = typeof value === "string" ? ids.get(value) : undefined;
      if (mapped === undefined && value !== null && column.notNull) {
        throw new DomainError("backupInvalid");
      }
      out[name] = mapped ?? null;
    } else if (column.columnType === "PgTimestamp" && typeof value === "string") {
      out[name] = new Date(value);
    } else {
      out[name] = value;
    }
  }
  return out;
}

/**
 * Conti e categorie puntano a una riga della stessa tabella: la madre va
 * inserita prima delle figlie.
 */
function parentsFirst(rows: Row[]): Row[] {
  if (!rows.some((row) => "parentId" in row)) return rows;
  const present = new Set(rows.map((row) => row.id));
  const placed = new Set<unknown>();
  const out: Row[] = [];
  let pending = rows;
  while (pending.length > 0) {
    const ready = pending.filter(
      (row) => !row.parentId || !present.has(row.parentId) || placed.has(row.parentId),
    );
    // Un ciclo nei dati: si inseriscono comunque, senza perdere righe.
    const batch = ready.length > 0 ? ready : pending;
    for (const row of batch) {
      placed.add(row.id);
      out.push(row);
    }
    pending = pending.filter((row) => !batch.includes(row));
  }
  return out;
}

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
