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
