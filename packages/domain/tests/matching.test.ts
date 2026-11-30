import { describe, expect, it } from "vitest";
import { uniquePairs, type MatchItem } from "../src/matching";

const manual = (id: string, date: string, amount: number, home = "bper"): MatchItem => ({ id, home, date, amount });

describe("uniquePairs", () => {
  it("abbina stesso conto, stesso importo e date vicine", () => {
    const pairs = uniquePairs(
      [manual("m1", "2026-11-27", -4680)],
      [manual("b1", "2026-11-28", -4680), manual("b2", "2026-11-28", -1299)],
    );
    expect(pairs).toEqual([["m1", "b1"]]);
  });

  it("non abbina importi diversi, conti diversi o date lontane", () => {
    const pairs = uniquePairs(
      [manual("m1", "2026-11-01", -4680)],
      [
        manual("b1", "2026-11-01", -4681),
        manual("b2", "2026-11-01", -4680, "revolut"),
        manual("b3", "2026-11-20", -4680),
      ],
    );
    expect(pairs).toEqual([]);
  });

  it("lascia stare una riga con due candidati", () => {
    const pairs = uniquePairs(
      [manual("m1", "2026-11-10", -150)],
      [manual("b1", "2026-11-09", -150), manual("b2", "2026-11-11", -150)],
    );
    expect(pairs).toEqual([]);
  });

  it("lascia stare un candidato conteso da due righe", () => {
    const pairs = uniquePairs(
      [manual("m1", "2026-11-10", -150), manual("m2", "2026-11-12", -150)],
      [manual("b1", "2026-11-11", -150)],
    );
    expect(pairs).toEqual([]);
  });

  it("tiene le coppie indipendenti nello stesso giro", () => {
    const pairs = uniquePairs(
      [manual("m1", "2026-11-14", 154200), manual("m2", "2026-11-26", 4000, "revolut")],
      [manual("b1", "2026-11-14", 154200), manual("b2", "2026-11-27", 4000, "revolut")],
    );
    expect(pairs).toEqual([
      ["m1", "b1"],
      ["m2", "b2"],
    ]);
  });
});
