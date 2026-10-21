import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@api/db";
import { allocations, incomeEvents, transactions } from "@api/db/schema";
import { createAccount } from "@api/data/accounts";
import { ensureEnvelopeForAccount } from "@api/data/envelopes";
import { createIncome, reconcileOpenIncomes } from "@api/data/payday";
import { seedHousehold } from "../support/fixtures";

async function pocket(householdId: string, parentId: string, name: string) {
  const id = await createAccount(householdId, {
    name,
    type: "pocket",
    category: "pocket",
    currency: "EUR",
    liquid: true,
    parentId,
    institutionId: null,
    ownerUserId: null,
    note: null,
  });
  return { id, envelopeId: await ensureEnvelopeForAccount(householdId, id, name, 1) };
}

describe("riconciliazione delle ripartizioni", () => {
  it("spunta le righe sullo stesso conto e quelle con l'accredito arrivato, poi chiude", async () => {
    const seed = await seedHousehold();
    const main = await ensureEnvelopeForAccount(seed.householdId, seed.defaultPocketId, "Principale", 0);
    const revolut = await createAccount(seed.householdId, {
      name: "Revolut",
      type: "checking",
      category: "operational",
      currency: "EUR",
      liquid: true,
      parentId: null,
      institutionId: null,
      ownerUserId: null,
      note: null,
    });
    const sfizi = await pocket(seed.householdId, revolut, "Sfizi");

    const incomeId = await createIncome(
      seed.householdId,
      { date: "2026-11-14", amount: 50000, currency: "EUR", kind: "salary", accountId: seed.accountId, templateId: null, note: null },
      seed.userId,
    );
    await db.insert(allocations).values([
      { householdId: seed.householdId, incomeEventId: incomeId, label: "Fisse", kind: "fixed", envelopeId: main, planned: 35000, priority: 1 },
      { householdId: seed.householdId, incomeEventId: incomeId, label: "Sfizi", kind: "fixed", envelopeId: sfizi.envelopeId, planned: 15000, priority: 2 },
    ]);

    // Prima dell'accredito: la riga sul conto stesso e fatta, l'altra no.
    await reconcileOpenIncomes(seed.householdId);
    let rows = await db.select().from(allocations).where(eq(allocations.incomeEventId, incomeId));
    expect(rows.find((row) => row.label === "Fisse")?.done).toBe(true);
    expect(rows.find((row) => row.label === "Sfizi")?.done).toBe(false);

    const [credit] = await db
      .insert(transactions)
      .values({
        householdId: seed.householdId,
        accountId: sfizi.id,
        bookedDate: "2026-11-15",
        amount: 15000,
        currency: "EUR",
        description: "Da BPER",
        providerRef: "eb:credit-1",
        kind: "income",
      })
      .returning({ id: transactions.id });

    await reconcileOpenIncomes(seed.householdId);
    rows = await db.select().from(allocations).where(eq(allocations.incomeEventId, incomeId));
    const sfiziRow = rows.find((row) => row.label === "Sfizi");
    expect(sfiziRow?.done).toBe(true);
    expect(sfiziRow?.transactionId).toBe(credit!.id);

    const [income] = await db.select().from(incomeEvents).where(eq(incomeEvents.id, incomeId));
    expect(income?.closedAt).not.toBeNull();
  });

  it("con qualcosa ancora da assegnare la ripartizione resta aperta", async () => {
    const seed = await seedHousehold();
    const main = await ensureEnvelopeForAccount(seed.householdId, seed.defaultPocketId, "Principale", 0);
    const incomeId = await createIncome(
      seed.householdId,
      { date: "2026-11-14", amount: 50000, currency: "EUR", kind: "salary", accountId: seed.accountId, templateId: null, note: null },
      seed.userId,
    );
    await db.insert(allocations).values({
      householdId: seed.householdId, incomeEventId: incomeId, label: "Fisse", kind: "fixed", envelopeId: main, planned: 30000, priority: 1,
    });
    await reconcileOpenIncomes(seed.householdId);
    const [income] = await db.select().from(incomeEvents).where(eq(incomeEvents.id, incomeId));
    expect(income?.closedAt).toBeNull();
  });
});
