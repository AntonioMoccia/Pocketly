import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@api/db";
import { accounts, bankAccounts, bankConnections, envelopes } from "@api/db/schema";
import { setupConnectionAccounts } from "@api/data/bank";
import { seedHousehold } from "../support/fixtures";

/** Una connessione come Revolut: un conto con IBAN e i Pocket senza. */
async function revolutLike() {
  const seed = await seedHousehold();
  const [connection] = await db
    .insert(bankConnections)
    .values({
      householdId: seed.householdId,
      aspspName: "Revolut",
      aspspCountry: "IT",
      status: "active",
      createdBy: seed.userId,
    } as typeof bankConnections.$inferInsert)
    .returning({ id: bankConnections.id });
  const add = async (name: string, iban: string | null) => {
    const [row] = await db
      .insert(bankAccounts)
      .values({
        householdId: seed.householdId,
        connectionId: connection!.id,
        providerAccountUid: `uid-${name}`,
        ibanMasked: iban,
        name,
        currency: "EUR",
      })
      .returning({ id: bankAccounts.id });
    return row!.id;
  };
  const sfizi = await add("Sfizi", null);
  const main = await add("Conto EUR", "IT89…1234");
  const vacanze = await add("Vacanze", null);
  return { seed, connectionId: connection!.id, main, sfizi, vacanze };
}

describe("conti della banca in Pocketly", () => {
  it("il conto con l'IBAN diventa il conto, gli altri i suoi Pocket", async () => {
    const { seed, connectionId } = await revolutLike();
    expect(await setupConnectionAccounts(seed.householdId, connectionId)).toEqual({ accounts: 1, pockets: 2 });

    const rows = await db.select().from(accounts).where(eq(accounts.householdId, seed.householdId));
    const revolut = rows.find((row) => row.name === "Revolut" && !row.parentId);
    expect(revolut).toBeDefined();
    const pockets = rows.filter((row) => row.parentId === revolut!.id && !row.isDefault).map((row) => row.name);
    expect(pockets.sort()).toEqual(["Sfizi", "Vacanze"]);
    // Ogni Pocket in banca ha la sua busta.
    const real = await db.select().from(envelopes).where(eq(envelopes.householdId, seed.householdId));
    expect(real.map((row) => row.name)).toEqual(expect.arrayContaining(["Sfizi", "Vacanze"]));

    // Ripetere non crea doppioni.
    expect(await setupConnectionAccounts(seed.householdId, connectionId)).toEqual({ accounts: 0, pockets: 0 });
  });
});
