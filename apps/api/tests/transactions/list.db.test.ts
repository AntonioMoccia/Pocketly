import { describe, expect, it } from "vitest";
import { db } from "@api/db";
import { transactions } from "@api/db/schema";
import { listTransactions } from "@api/data/transactions";
import { createAccount } from "@api/data/accounts";
import { seedHousehold } from "../support/fixtures";

describe("listTransactions per conto", () => {
  it("il filtro su un conto include i movimenti dei suoi Pocket", async () => {
    const seed = await seedHousehold();
    const pocketId = await createAccount(seed.householdId, {
      name: "Vacanze",
      type: "pocket",
      category: "pocket",
      currency: "EUR",
      liquid: true,
      parentId: seed.accountId,
      institutionId: null,
      ownerUserId: null,
      note: null,
    });
    const base = { householdId: seed.householdId, currency: "EUR", kind: "expense" as const };
    await db.insert(transactions).values([
      { ...base, accountId: seed.accountId, bookedDate: "2026-10-01", amount: -100, description: "Sul conto", providerRef: "a" },
      { ...base, accountId: pocketId, bookedDate: "2026-10-02", amount: -200, description: "Sul Pocket", providerRef: "b" },
    ]);

    const onAccount = await listTransactions(seed.householdId, { accountId: seed.accountId });
    expect(onAccount.map((row) => row.description).sort()).toEqual(["Sul Pocket", "Sul conto"]);

    const onPocket = await listTransactions(seed.householdId, { accountId: pocketId });
    expect(onPocket.map((row) => row.description)).toEqual(["Sul Pocket"]);
  });
});

describe("categorizeTransaction e Pocket di un'altra banca", () => {
  it("un movimento non finisce in un Pocket di un altro conto", async () => {
    const { categorizeTransaction } = await import("@api/data/transactions");
    const { ensureEnvelopeForAccount } = await import("@api/data/envelopes");
    const { eq } = await import("drizzle-orm");
    const seed = await seedHousehold();
    const otherBank = await createAccount(seed.householdId, {
      name: "Revolut", type: "checking", category: "operational", currency: "EUR", liquid: true,
      parentId: null, institutionId: null, ownerUserId: null, note: null,
    });
    const otherPocket = await createAccount(seed.householdId, {
      name: "Sfizi", type: "pocket", category: "pocket", currency: "EUR", liquid: true,
      parentId: otherBank, institutionId: null, ownerUserId: null, note: null,
    });
    const ownPocket = await createAccount(seed.householdId, {
      name: "Casa", type: "pocket", category: "pocket", currency: "EUR", liquid: true,
      parentId: seed.accountId, institutionId: null, ownerUserId: null, note: null,
    });
    const foreign = await ensureEnvelopeForAccount(seed.householdId, otherPocket, "Sfizi", 1);
    const own = await ensureEnvelopeForAccount(seed.householdId, ownPocket, "Casa", 2);
    const [row] = await db
      .insert(transactions)
      .values({
        householdId: seed.householdId, accountId: seed.accountId, bookedDate: "2026-10-05", amount: -500,
        currency: "EUR", description: "Bar", providerRef: "x", kind: "expense",
      })
      .returning({ id: transactions.id });

    await categorizeTransaction(seed.householdId, row!.id, { categoryId: null, envelopeId: foreign });
    let [after] = await db.select().from(transactions).where(eq(transactions.id, row!.id));
    expect(after?.envelopeId).toBeNull();

    await categorizeTransaction(seed.householdId, row!.id, { categoryId: null, envelopeId: own });
    [after] = await db.select().from(transactions).where(eq(transactions.id, row!.id));
    expect(after?.envelopeId).toBe(own);
  });
});
