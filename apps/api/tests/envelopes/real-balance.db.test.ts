import { describe, expect, it } from "vitest";
import { createAccount, type AccountInput } from "@api/data/accounts";
import { ensureEnvelopeForAccount, listEnvelopes } from "@api/data/envelopes";
import { seedHousehold } from "../support/fixtures";

const base: AccountInput = {
  name: "Conto",
  type: "checking",
  category: "operational",
  currency: "EUR",
  liquid: true,
  parentId: null,
  institutionId: null,
  ownerUserId: null,
  note: null,
};

describe("disponibile delle buste reali", () => {
  it("la busta del conto principale vale il Principale, non anche i Pocket con busta propria", async () => {
    const seed = await seedHousehold();
    const balance = (amount: number) => ({ amount, date: "2026-10-01", rateToBase: 1, userId: seed.userId });

    // Il saldo iniziale di un conto principale va nel suo Pocket Principale.
    const mainId = await createAccount(seed.householdId, { ...base, name: "Banca" }, balance(10_000));
    const pocketId = await createAccount(
      seed.householdId,
      { ...base, name: "Vacanza", type: "pocket", category: "pocket", parentId: mainId },
      balance(5_000),
    );
    await ensureEnvelopeForAccount(seed.householdId, mainId, "Banca", 0);
    await ensureEnvelopeForAccount(seed.householdId, pocketId, "Vacanza", 1);

    const rows = await listEnvelopes(seed.householdId, { month: "2026-10-01" });
    const main = rows.find((row) => row.accountId === mainId);
    const pocket = rows.find((row) => row.accountId === pocketId);

    expect(pocket?.availableCents).toBe(5_000);
    // Prima valeva 15.000: i 50 € della Vacanza contati due volte.
    expect(main?.availableCents).toBe(10_000);
  });
});
