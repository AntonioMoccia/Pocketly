import { describe, expect, it } from "vitest";
import { reconcileAllocations, type ReconcileAccount } from "../src/reconcile";

const accounts: ReconcileAccount[] = [
  { id: "bper", parentId: null, isDefault: false, virtual: false },
  { id: "bper-main", parentId: "bper", isDefault: true, virtual: false },
  { id: "bper-casa", parentId: "bper", isDefault: false, virtual: true },
  { id: "rev", parentId: null, isDefault: false, virtual: false },
  { id: "rev-sfizi", parentId: "rev", isDefault: false, virtual: false },
  { id: "rev-auto", parentId: "rev", isDefault: false, virtual: false },
];

const income = { accountId: "bper", date: "2026-11-14" };

describe("reconcileAllocations", () => {
  it("le righe che restano sullo stesso conto sono fatte senza bonifico", () => {
    const result = reconcileAllocations({
      income,
      accounts,
      lines: [
        { id: "l1", accountId: "bper-main", plannedCents: 26000 },
        { id: "l2", accountId: "bper-casa", plannedCents: 5000 },
      ],
      credits: [],
    });
    expect(result).toEqual([
      { allocationId: "l1", transactionId: null },
      { allocationId: "l2", transactionId: null },
    ]);
  });

  it("una riga verso un altro conto si spunta quando arriva l'accredito dello stesso importo", () => {
    const result = reconcileAllocations({
      income,
      accounts,
      lines: [{ id: "l1", accountId: "rev-sfizi", plannedCents: 15000 }],
      credits: [{ id: "t1", accountId: "rev-sfizi", amountCents: 15000, date: "2026-11-15" }],
    });
    expect(result).toEqual([{ allocationId: "l1", transactionId: "t1" }]);
  });

  it("due righe con lo stesso importo usano due accrediti diversi", () => {
    const result = reconcileAllocations({
      income,
      accounts,
      lines: [
        { id: "l1", accountId: "rev-sfizi", plannedCents: 5000 },
        { id: "l2", accountId: "rev-auto", plannedCents: 5000 },
      ],
      credits: [
        { id: "t1", accountId: "rev-auto", amountCents: 5000, date: "2026-11-15" },
        { id: "t2", accountId: "rev-sfizi", amountCents: 5000, date: "2026-11-15" },
      ],
    });
    expect(result).toEqual([
      { allocationId: "l1", transactionId: "t2" },
      { allocationId: "l2", transactionId: "t1" },
    ]);
  });

  it("niente abbinamento con importo diverso, conto diverso o fuori finestra", () => {
    const result = reconcileAllocations({
      income,
      accounts,
      lines: [{ id: "l1", accountId: "rev-sfizi", plannedCents: 15000 }],
      credits: [
        { id: "a", accountId: "rev-sfizi", amountCents: 14999, date: "2026-11-15" },
        { id: "b", accountId: "rev-auto", amountCents: 15000, date: "2026-11-15" },
        { id: "c", accountId: "rev-sfizi", amountCents: 15000, date: "2026-11-13" },
        { id: "d", accountId: "rev-sfizi", amountCents: 15000, date: "2026-11-30" },
      ],
    });
    expect(result).toEqual([]);
  });

  it("un accredito gia usato da un'altra riga non si riusa", () => {
    const result = reconcileAllocations({
      income,
      accounts,
      lines: [{ id: "l1", accountId: "rev-sfizi", plannedCents: 15000 }],
      credits: [{ id: "t1", accountId: "rev-sfizi", amountCents: 15000, date: "2026-11-15" }],
      usedTransactionIds: new Set(["t1"]),
    });
    expect(result).toEqual([]);
  });

  it("senza conto d'arrivo dell'entrata non si deduce niente", () => {
    const result = reconcileAllocations({
      income: { accountId: null, date: "2026-11-14" },
      accounts,
      lines: [{ id: "l1", accountId: "bper-main", plannedCents: 100 }],
      credits: [],
    });
    expect(result).toEqual([]);
  });
});
