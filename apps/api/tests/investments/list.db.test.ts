import { describe, expect, it } from "vitest";
import { createAccount, type AccountInput } from "@api/data/accounts";
import { listInvestments } from "@api/data/investments";
import { seedHousehold } from "../support/fixtures";

const base = (patch: Partial<AccountInput>): AccountInput => ({
  name: "x", type: "checking", category: "operational", currency: "EUR", liquid: false,
  parentId: null, institutionId: null, ownerUserId: null, note: null, ...patch,
});

describe("listInvestments", () => {
  it("include i Pocket d'investimento e non conta due volte il conto che li contiene", async () => {
    const seed = await seedHousehold();
    // Trade Republic operativo con un Pocket ETF di categoria investimenti.
    const tr = await createAccount(seed.householdId, base({ name: "Trade Republic" }));
    await createAccount(seed.householdId, base({ name: "ETF", type: "pocket", category: "investments", parentId: tr }));
    // Un conto d'investimento senza Pocket.
    await createAccount(seed.householdId, base({ name: "Buoni", type: "investment", category: "guaranteed_capital" }));
    // Un conto d'investimento con un Pocket d'investimento: si elenca solo il Pocket.
    const broker = await createAccount(seed.householdId, base({ name: "Broker", type: "investment", category: "investments" }));
    await createAccount(seed.householdId, base({ name: "PAC", type: "pocket", category: "investments", parentId: broker }));

    const names = (await listInvestments(seed.householdId)).map((row) => row.account.name).sort();
    expect(names).toEqual(["Buoni", "ETF", "PAC"]);
  });
});
