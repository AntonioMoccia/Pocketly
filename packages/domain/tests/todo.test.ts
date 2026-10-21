import { describe, expect, it } from "vitest";
import { buildTodoList } from "../src/todo";

const empty = {
  consents: [],
  incomesToSplit: [],
  openSplits: [],
  overspent: [],
  uncategorized: 0,
  transferTodos: 0,
  staleManual: 0,
};

describe("buildTodoList", () => {
  it("senza niente da fare la lista e vuota", () => {
    expect(buildTodoList(empty)).toEqual([]);
  });

  it("ordina per urgenza: consenso, entrate, ripartizioni, sforamenti, categorie, giroconti, saldi", () => {
    const list = buildTodoList({
      consents: [{ connectionId: "c1", bank: "Revolut", status: "expiring", days: 9 }],
      incomesToSplit: [{ transactionId: "t1", description: "Stipendio", amountCents: 154200, currency: "EUR", date: "2026-11-14" }],
      openSplits: [{ incomeId: "i1", pendingLines: 2, unassignedCents: 0, currency: "EUR" }],
      overspent: [{ envelopeId: "e1", name: "Sfizi", availableCents: -1200 }],
      uncategorized: 6,
      transferTodos: 2,
      staleManual: 5,
    });
    expect(list.map((item) => item.type)).toEqual([
      "consent",
      "income",
      "split",
      "overspent",
      "categorize",
      "transfers",
      "balances",
    ]);
  });

  it("un consenso scaduto viene prima di uno in scadenza", () => {
    const list = buildTodoList({
      ...empty,
      consents: [
        { connectionId: "a", bank: "BPER", status: "expiring", days: 3 },
        { connectionId: "b", bank: "Revolut", status: "expired", days: 0 },
      ],
    });
    expect(list.map((item) => (item.type === "consent" ? item.connectionId : ""))).toEqual(["b", "a"]);
  });

  it("le entrate piu recenti prima", () => {
    const list = buildTodoList({
      ...empty,
      incomesToSplit: [
        { transactionId: "old", description: "A", amountCents: 1, currency: "EUR", date: "2026-10-01" },
        { transactionId: "new", description: "B", amountCents: 1, currency: "EUR", date: "2026-11-01" },
      ],
    });
    expect(list.map((item) => (item.type === "income" ? item.transactionId : ""))).toEqual(["new", "old"]);
  });
});
