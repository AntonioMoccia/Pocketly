import { describe, expect, it } from "vitest";
import { closePreviousMonthAll } from "@api/data/envelopes";
import { seedHousehold } from "../support/fixtures";

describe("chiusura automatica del mese", () => {
  it("chiude il mese precedente una volta sola, senza utente", async () => {
    const seed = await seedHousehold();
    const first = await closePreviousMonthAll("2026-11-01");
    expect(first.find((row) => row.householdId === seed.householdId)?.result.alreadyClosed).toBe(false);
    const second = await closePreviousMonthAll("2026-11-01");
    expect(second.find((row) => row.householdId === seed.householdId)?.result.alreadyClosed).toBe(true);
    expect(first.find((row) => row.householdId === seed.householdId)?.result.month).toBe("2026-10-01");
  });
});
