import { describe, expect, it } from "vitest";
import { db } from "@api/db";
import { categories, transactions } from "@api/db/schema";
import { todoList } from "@api/data/todo";
import { seedHousehold } from "../support/fixtures";

describe("todoList", () => {
  it("propone di ripartire un'entrata arrivata dalla banca, non un giroconto", async () => {
    const seed = await seedHousehold();
    const [salary] = await db
      .insert(categories)
      .values({ householdId: seed.householdId, name: "Stipendio", kind: "income" })
      .returning({ id: categories.id });
    const date = new Date().toISOString().slice(0, 10);
    await db.insert(transactions).values([
      {
        householdId: seed.householdId, accountId: seed.accountId, bookedDate: date, amount: 154200, currency: "EUR",
        description: "STIPENDIO ACME", providerRef: "s1", kind: "income", categoryId: salary!.id,
      },
      {
        householdId: seed.householdId, accountId: seed.accountId, bookedDate: date, amount: 40500, currency: "EUR",
        description: "Giroconto", providerRef: "g1", kind: "transfer", transferGroupId: crypto.randomUUID(),
      },
    ]);

    const list = await todoList(seed.householdId);
    const incomes = list.filter((item) => item.type === "income");
    expect(incomes).toHaveLength(1);
    expect(incomes[0]).toMatchObject({ description: "STIPENDIO ACME", amountCents: 154200 });
  });

  it("un rimborso non viene proposto come entrata da ripartire", async () => {
    const seed = await seedHousehold();
    const [refunds] = await db
      .insert(categories)
      .values({ householdId: seed.householdId, name: "Rimborsi", kind: "income" })
      .returning({ id: categories.id });
    await db.insert(transactions).values({
      householdId: seed.householdId, accountId: seed.accountId, bookedDate: new Date().toISOString().slice(0, 10),
      amount: 6750, currency: "EUR", description: "Rimborso cena", providerRef: "r1", kind: "income", categoryId: refunds!.id,
    });
    const list = await todoList(seed.householdId);
    expect(list.filter((item) => item.type === "income")).toHaveLength(0);
  });

  it("un household in ordine non ha niente da fare", async () => {
    const seed = await seedHousehold();
    const list = await todoList(seed.householdId);
    // Il conto appena creato non ha saldo: e l'unica cosa da fare.
    expect(list.every((item) => item.type === "balances")).toBe(true);
  });
});
