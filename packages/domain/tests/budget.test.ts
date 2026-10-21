import { describe, expect, it } from "vitest";
import {
  budgetMonthParam,
  budgetTotals,
  groupBudget,
  moveSources,
  moveTargets,
  overspentEnvelopes,
  parseBudgetMonth,
  previewMove,
  shiftBudgetMonth,
  sortForBudget,
  unassignedIncome,
  usedRatio,
  type BudgetEnvelope,
} from "@pocketly/domain/budget";

const row = (partial: Partial<BudgetEnvelope> & { id: string }): BudgetEnvelope => {
  const base = {
    name: partial.id,
    kind: "real" as const,
    accountId: `acc-${partial.id}`,
    archived: false,
    carryOverCents: 0,
    assignedCents: 0,
    movedInCents: 0,
    movedOutCents: 0,
    spentCents: 0,
    mainAccountName: "Revolut",
    accountCurrency: "EUR",
    ...partial,
  };
  const budgeted =
    partial.budgetedCents ??
    base.carryOverCents + base.assignedCents + base.movedInCents - base.movedOutCents;
  const available = partial.availableCents ?? budgeted - base.spentCents;
  return {
    ...base,
    budgetedCents: budgeted,
    availableCents: available,
    overspent: available < 0,
    overspentByCents: available < 0 ? -available : 0,
  };
};

describe("mese del budget", () => {
  it("legge YYYY-MM e date intere", () => {
    expect(parseBudgetMonth("2026-03", "2026-10-19")).toBe("2026-03-01");
    expect(parseBudgetMonth("2026-03-15", "2026-10-19")).toBe("2026-03-01");
  });

  it("ripiega sul mese di oggi con un valore non valido", () => {
    expect(parseBudgetMonth(undefined, "2026-10-19")).toBe("2026-10-01");
    expect(parseBudgetMonth("2026-13", "2026-10-19")).toBe("2026-10-01");
    expect(parseBudgetMonth("ciao", "2026-10-19")).toBe("2026-10-01");
  });

  it("sposta il mese e scrive il parametro", () => {
    expect(shiftBudgetMonth("2026-01-01", -1)).toBe("2025-12-01");
    expect(shiftBudgetMonth("2026-12-01", 1)).toBe("2027-01-01");
    expect(budgetMonthParam("2026-03-01")).toBe("2026-03");
  });
});

describe("totali del budget", () => {
  it("somma assegnato netto, riporto, speso e disponibile", () => {
    const totals = budgetTotals(
      [
        row({ id: "a", assignedCents: 10000, carryOverCents: 2000, spentCents: 5000 }),
        row({ id: "b", assignedCents: 5000, movedOutCents: 1000, spentCents: 6000 }),
        row({ id: "c", movedInCents: 1000 }),
      ],
      "EUR",
    );
    expect(totals.assignedCents).toBe(15000);
    expect(totals.carryOverCents).toBe(2000);
    expect(totals.budgetedCents).toBe(17000);
    expect(totals.spentCents).toBe(11000);
    expect(totals.availableCents).toBe(6000);
    expect(totals.overspentCount).toBe(1);
    expect(totals.overspentCents).toBe(2000);
    expect(totals.envelopeCount).toBe(3);
    expect(totals.usedRatio).toBeCloseTo(11000 / 17000);
  });

  it("lascia fuori altre valute e buste archiviate", () => {
    const totals = budgetTotals(
      [
        row({ id: "a", assignedCents: 1000 }),
        row({ id: "usd", assignedCents: 9999, accountCurrency: "USD" }),
        row({ id: "old", assignedCents: 5000, archived: true }),
      ],
      "EUR",
    );
    expect(totals.assignedCents).toBe(1000);
    expect(totals.excludedCount).toBe(1);
    expect(totals.envelopeCount).toBe(1);
  });

  it("senza previsto ma con spese la barra e piena", () => {
    expect(budgetTotals([row({ id: "a", spentCents: 100 })], "EUR").usedRatio).toBe(1);
    expect(budgetTotals([], "EUR").usedRatio).toBe(0);
    expect(usedRatio({ spentCents: 50, budgetedCents: 100 })).toBe(0.5);
    expect(usedRatio({ spentCents: 500, budgetedCents: 100 })).toBe(1);
  });
});

describe("ordine e gruppi", () => {
  it("mette prima le sforate, dalla piu grande", () => {
    const sorted = sortForBudget([
      row({ id: "ok", assignedCents: 100 }),
      row({ id: "small", spentCents: 100 }),
      row({ id: "big", spentCents: 500 }),
    ]);
    expect(sorted.map((envelope) => envelope.id)).toEqual(["big", "small", "ok"]);
    expect(overspentEnvelopes(sorted).map((envelope) => envelope.id)).toEqual(["big", "small"]);
  });

  it("raggruppa per conto principale con le virtuali in fondo", () => {
    const groups = groupBudget([
      row({ id: "v", kind: "virtual", assignedCents: 100 }),
      row({ id: "a1", mainAccountName: "Fineco", assignedCents: 100 }),
      row({ id: "b1", mainAccountName: "Revolut", assignedCents: 100 }),
      row({ id: "b2", mainAccountName: "Revolut", spentCents: 50 }),
      row({ id: "x", mainAccountName: "Fineco", archived: true }),
    ]);
    expect(groups.map((group) => group.key)).toEqual(["account:Revolut", "account:Fineco", "virtual"]);
    expect(groups[0]!.envelopes.map((envelope) => envelope.id)).toEqual(["b2", "b1"]);
    expect(groups[0]!.overspentCount).toBe(1);
    expect(groups[0]!.availableCents).toBe(50);
    expect(groups[1]!.envelopes).toHaveLength(1);
    expect(groups[2]!.name).toBeNull();
  });
});

describe("entrate non assegnate", () => {
  it("conta solo le entrate del mese nella valuta", () => {
    const result = unassignedIncome(
      [
        { date: "2026-10-01", amount: 200000, allocated: 150000, currency: "EUR" },
        { date: "2026-10-20", amount: 10000, allocated: 12000, currency: "EUR " },
        { date: "2026-09-30", amount: 99999, allocated: 0, currency: "EUR" },
        { date: "2026-10-05", amount: 5000, allocated: 0, currency: "USD" },
      ],
      "2026-10-01",
      "EUR",
    );
    expect(result).toEqual({ incomeCents: 210000, unassignedCents: 50000, count: 2 });
  });
});

describe("spostamenti", () => {
  const envelopes = [
    row({ id: "a", assignedCents: 1000 }),
    row({ id: "b", accountId: "acc-a", assignedCents: 0 }),
    row({ id: "usd", assignedCents: 500, accountCurrency: "USD" }),
    row({ id: "old", assignedCents: 500, archived: true }),
  ];

  it("propone come fonti solo buste con disponibile", () => {
    expect(moveSources(envelopes).map((envelope) => envelope.id)).toEqual(["a", "usd"]);
  });

  it("propone come destinazioni buste della stessa valuta", () => {
    expect(moveTargets(envelopes, "a").map((envelope) => envelope.id)).toEqual(["b"]);
    expect(moveTargets(envelopes, "missing")).toEqual([]);
  });

  it("mostra prima e dopo e il giroconto", () => {
    const same = previewMove(envelopes[0]!, envelopes[1]!, 300);
    expect(same).toEqual({
      fromBeforeCents: 1000,
      fromAfterCents: 700,
      toBeforeCents: 0,
      toAfterCents: 300,
      needsTransfer: false,
    });
    expect(previewMove(envelopes[0]!, envelopes[2]!, 100).needsTransfer).toBe(true);
  });
});
