import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { parseAssociatedActs, shortenAssociatedActs } from "../../src/utils.ts";

const word = fc.string({ minLength: 1, maxLength: 12 }).filter(s => !/[\[\]•]/.test(s) && s.trim() === s && s.length > 0);
const acts = fc.array(word, { minLength: 0, maxLength: 8 });

describe("shortenAssociatedActs properties", () => {
  it("is identity for 0 or 1 act", () => {
    fc.assert(fc.property(word, fc.array(word, { maxLength: 1 }), (base, a) => {
      const name = a.length ? `${base} [${a[0]}]` : base;
      expect(shortenAssociatedActs(name)).toBe(name);
    }));
  });
  it("for n>1 acts shows the first and (+n-1 more)", () => {
    fc.assert(fc.property(word, acts.filter(a => a.length > 1), (base, a) => {
      const out = shortenAssociatedActs(`${base} [${a.join(" • ")}]`);
      expect(out).toBe(`${base} [${a[0]} (+${a.length - 1} more)]`);
      expect(out.length).toBeLessThanOrEqual(`${base} [${a.join(" • ")}]`.length + 16);
    }));
  });
  it("never splits on a slash: slash-bearing acts keep their count", () => {
    fc.assert(fc.property(word, fc.array(fc.tuple(word, word).map(([x, y]) => `${x}/${y}`), { minLength: 1, maxLength: 6 }), (base, a) => {
      const p = parseAssociatedActs(`${base} [${a.join(" • ")}]`);
      expect(p.acts).toEqual(a);
    }));
  });
  it("is idempotent in act count and parse round-trips", () => {
    fc.assert(fc.property(word, acts, (base, a) => {
      const name = a.length ? `${base} [${a.join(" • ")}]` : base;
      const p = parseAssociatedActs(name);
      expect(p.base).toBe(base);
      expect(p.acts).toEqual(a);
      expect(shortenAssociatedActs(shortenAssociatedActs(name))).toBe(shortenAssociatedActs(name));
    }));
  });
});
