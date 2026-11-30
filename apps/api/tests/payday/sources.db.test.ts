import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@api/db";
import { allocations, transactions } from "@api/db/schema";
import { createAccount } from "@api/data/accounts";
import { ensureEnvelopeForAccount } from "@api/data/envelopes";
import { createIncome, getPayday, reconcileOpenIncomes, replaceAllocations } from "@api/data/payday";
import { DomainError } from "@pocketly/domain/errors";
import { seedHousehold } from "../support/fixtures";

async function credit(householdId: string, accountId: string, amount: number, ref: string) {
  const [row] = await db
    .insert(transactions)
    .values({
      householdId,
      accountId,
      bookedDate: "2026-11-27",
      amount,
      currency: "EUR",
      description: ref,
      providerRef: ref,
      kind: "income",
    })
    .returning({ id: transactions.id });
  return row!.id;
}

function line(id: string, envelopeId: string, amountCents: number, priority: number) {
  return {
    id,
    label: id,
    kind: "fixed" as const,
    envelopeId,
    amountCents,
    percentBps: 0,
    percentBasis: "gross" as const,
    priority,
  };
}

describe("entrate accorpate da piu conti", () => {
  it("si ripartiscono insieme e ogni riga parte dalla banca giusta", async () => {
    const seed = await seedHousehold();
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
    const bperEnvelope = await ensureEnvelopeForAccount(seed.householdId, seed.defaultPocketId, "Fisse", 0);
    const revolutEnvelope = await ensureEnvelopeForAccount(seed.householdId, revolut, "Sfizi", 1);

    const salary = await credit(seed.householdId, seed.accountId, 150000, "csv:stipendio");
    const sale = await credit(seed.householdId, revolut, 4000, "csv:vinted");

    const incomeId = await createIncome(
      seed.householdId,
      {
        date: "2026-11-27",
        amount: 154000,
        currency: "EUR",
        kind: "salary",
        accountId: seed.accountId,
        templateId: null,
        note: null,
        transactionIds: [salary, sale],
      },
      seed.userId,
    );

    // Entrambi i movimenti risultano ripartiti.
    const linked = await db.select().from(transactions).where(eq(transactions.incomeEventId, incomeId));
    expect(linked).toHaveLength(2);

    await replaceAllocations(seed.householdId, incomeId, [
      line("fisse", bperEnvelope, 150000, 1),
      line("sfizi", revolutEnvelope, 4000, 2),
    ]);

    const payday = await getPayday(seed.householdId, incomeId);
    expect(payday?.sources.map((source) => source.accountId)).toEqual([seed.accountId, revolut]);
    const fisse = payday?.allocations.find((row) => row.label === "fisse");
    const sfizi = payday?.allocations.find((row) => row.label === "sfizi");
    expect(fisse?.sourceAccountId).toBe(seed.accountId);
    expect(sfizi?.sourceAccountId).toBe(revolut);

    // Nessuno spostamento tra banche: le righe restano dove arrivano i soldi.
    await reconcileOpenIncomes(seed.householdId, { close: false, incomeId });
    const rows = await db.select().from(allocations).where(eq(allocations.incomeEventId, incomeId));
    expect(rows.every((row) => row.done)).toBe(true);
  });

  it("la scelta fatta a mano resta, e un conto estraneo non si accetta", async () => {
    const seed = await seedHousehold();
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
    const other = await seedHousehold();
    const bperEnvelope = await ensureEnvelopeForAccount(seed.householdId, seed.defaultPocketId, "Fisse", 0);
    const salary = await credit(seed.householdId, seed.accountId, 100000, "csv:stipendio-2");
    const sale = await credit(seed.householdId, revolut, 100000, "csv:bonus-2");

    const incomeId = await createIncome(
      seed.householdId,
      {
        date: "2026-11-27",
        amount: 200000,
        currency: "EUR",
        kind: "salary",
        accountId: seed.accountId,
        templateId: null,
        note: null,
        transactionIds: [salary, sale],
      },
      seed.userId,
    );

    await replaceAllocations(seed.householdId, incomeId, [
      { ...line("a", bperEnvelope, 100000, 1), sourceAccountId: revolut },
      { ...line("b", bperEnvelope, 100000, 2), sourceAccountId: other.accountId },
    ]);
    const payday = await getPayday(seed.householdId, incomeId);
    expect(payday?.allocations.find((row) => row.label === "a")?.sourceAccountId).toBe(revolut);
    // Il conto di un'altra casa si scarta e l'app ne sceglie uno dei suoi.
    expect(payday?.allocations.find((row) => row.label === "b")?.sourceAccountId).toBe(seed.accountId);
  });

  it("un movimento gia ripartito non si ripartisce due volte", async () => {
    const seed = await seedHousehold();
    const salary = await credit(seed.householdId, seed.accountId, 100000, "csv:stipendio-3");
    const input = {
      date: "2026-11-27",
      amount: 100000,
      currency: "EUR",
      kind: "salary" as const,
      accountId: seed.accountId,
      templateId: null,
      note: null,
      transactionIds: [salary],
    };
    await createIncome(seed.householdId, input, seed.userId);
    await expect(createIncome(seed.householdId, input, seed.userId)).rejects.toBeInstanceOf(DomainError);
  });
});
