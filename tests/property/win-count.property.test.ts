import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { formatWinCount, formatLineStats } from "../../src/utils.ts";

describe("formatWinCount properties", () => {
  it("renders the count then 'win' iff n === 1, else 'wins'", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 1_000_000 }), (n) => {
      expect(formatWinCount(n)).toBe(n === 1 ? "1 win" : `${n} wins`);
    }));
  });
  it("never produces '1 wins' or 'win(s)'", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 0, max: 1_000_000 }), (n, v) => {
      for (const s of [formatWinCount(n), formatLineStats(v, n)]) {
        expect(s).not.toMatch(/\b1 wins\b/);
        expect(s).not.toMatch(/win\(s\)/);
      }
    }));
  });
});
