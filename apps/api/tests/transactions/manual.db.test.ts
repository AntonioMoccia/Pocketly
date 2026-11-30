import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@api/db";
import { categories, transactions } from "@api/db/schema";
import { createManualTransaction, mergeManualDuplicates } from "@api/data/transactions";
import { createIncome, linkIncomeCredits } from "@api/data/payday";
import { seedHousehold } from "../support/fixtures";

async function bankRow(householdId: string, accountId: string, date: string, amount: number, ref: string) {
  const [row] = await db
    .insert(transactions)
    .values({
      householdId,
      accountId,
      bookedDate: date,
      amount,
      currency: "EUR",
      description: "Riga della banca",
      providerRef: ref,
      kind: amount > 0 ? "income" : "expense",
    })
    .returning({ id: transactions.id });
  return row!.id;
}

describe("movimenti scritti a mano", () => {
  it("si fondono con la riga della banca, tenendo le scelte fatte a mano", async () => {
    const seed = await seedHousehold();
    const [category] = await db
      .insert(categories)
      .values({ householdId: seed.householdId, name: "Spesa alimentare", kind: "expense" })
      .returning({ id: categories.id });

    const manualId = await createManualTransaction(seed.householdId, {
      accountId: seed.accountId,
      date: "2026-11-26",
      amount: -4680,
      description: "Conad",
      categoryId: category!.id,
      note: "spesa della settimana",
    });
    const bankId = await bankRow(seed.householdId, seed.accountId, "2026-11-27", -4680, "csv:conad-1");

    expect(await mergeManualDuplicates(seed.householdId)).toBe(1);

    const rows = await db.select().from(transactions).where(eq(transactions.householdId, seed.householdId));
    expect(rows.map((row) => row.id)).toEqual([bankId]);
    expect(rows[0]?.categoryId).toBe(category!.id);
    expect(rows[0]?.note).toBe("spesa della settimana");
    expect(rows.some((row) => row.id === manualId)).toBe(false);
  });

  it("non tocca niente se il candidato non e uno solo", async () => {
    const seed = await seedHousehold();
    await createManualTransaction(seed.householdId, {
      accountId: seed.accountId,
      date: "2026-11-10",
      amount: -150,
      description: "Caffe",
      categoryId: null,
      note: null,
    });
    await bankRow(seed.householdId, seed.accountId, "2026-11-09", -150, "csv:caffe-1");
    await bankRow(seed.householdId, seed.accountId, "2026-11-11", -150, "csv:caffe-2");

    expect(await mergeManualDuplicates(seed.householdId)).toBe(0);
    const rows = await db.select().from(transactions).where(eq(transactions.householdId, seed.householdId));
    expect(rows).toHaveLength(3);
  });
});

describe("entrate ripartite a mano", () => {
  it("trovano l'accredito arrivato dopo e non tornano tra le entrate da ripartire", async () => {
    const seed = await seedHousehold();
    const day = new Date().toISOString().slice(0, 10);
    const incomeId = await createIncome(
      seed.householdId,
      { date: day, amount: 154200, currency: "EUR", kind: "salary", accountId: seed.accountId, templateId: null, note: null },
      seed.userId,
    );
    // L'accredito arriva sul Principale: conta come il conto che lo contiene.
    const creditId = await bankRow(seed.householdId, seed.defaultPocketId, day, 154200, "eb:stipendio-1");

    expect(await linkIncomeCredits(seed.householdId)).toBe(1);
    const [credit] = await db.select().from(transactions).where(eq(transactions.id, creditId));
    expect(credit?.incomeEventId).toBe(incomeId);
  });

  it("si legano subito se l'accredito c'era gia", async () => {
    const seed = await seedHousehold();
    const day = new Date().toISOString().slice(0, 10);
    const creditId = await bankRow(seed.householdId, seed.accountId, day, 4000, "eb:vinted-1");
    const incomeId = await createIncome(
      seed.householdId,
      { date: day, amount: 4000, currency: "EUR", kind: "sale", accountId: seed.accountId, templateId: null, note: null },
      seed.userId,
    );
    const [credit] = await db.select().from(transactions).where(eq(transactions.id, creditId));
    expect(credit?.incomeEventId).toBe(incomeId);
  });
});
