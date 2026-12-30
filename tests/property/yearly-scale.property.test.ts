import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { barScaleMaxes } from '../../src/yearly-scale.ts';

const valuesArb = fc.array(fc.integer({ min: 0, max: 1_000_000 }), { maxLength: 12 });
// An All-Time set plus 0..6 year sets.
const setsArb = fc.record({
  allTime: valuesArb,
  years: fc.array(valuesArb, { maxLength: 6 }),
});

function build(s: { allTime: number[]; years: number[][] }): Map<string, number[]> {
  const m = new Map<string, number[]>([['all-time', s.allTime]]);
  s.years.forEach((v, i) => m.set(String(2026 - i), v));
  return m;
}
const maxOf = (vs: number[]) => vs.reduce((a, b) => Math.max(a, b), 0);
const SEP = new Set(['all-time']);

describe('barScaleMaxes properties', () => {
  it('All-Time max is the max of All-Time values only', () => {
    fc.assert(fc.property(setsArb, s => {
      expect(barScaleMaxes(build(s), v => v, SEP).get('all-time')).toBe(maxOf(s.allTime));
    }));
  });

  it('every year set gets the same max: the max over all year sets', () => {
    fc.assert(fc.property(setsArb, s => {
      const out = barScaleMaxes(build(s), v => v, SEP);
      const yearMax = maxOf(s.years.flat());
      s.years.forEach((_, i) => expect(out.get(String(2026 - i))).toBe(yearMax));
    }));
  });

  it('year scale does not depend on All-Time values', () => {
    fc.assert(fc.property(setsArb, valuesArb, (s, otherAllTime) => {
      const a = barScaleMaxes(build(s), v => v, SEP);
      const b = barScaleMaxes(build({ ...s, allTime: otherAllTime }), v => v, SEP);
      s.years.forEach((_, i) => expect(b.get(String(2026 - i))).toBe(a.get(String(2026 - i))));
    }));
  });

  it('no bar exceeds 100% of its set scale, and the longest bar of the scale group is 100%', () => {
    fc.assert(fc.property(setsArb, s => {
      const sets = build(s);
      const out = barScaleMaxes(sets, v => v, SEP);
      for (const [k, vs] of sets) {
        const max = out.get(k)!;
        for (const v of vs) expect(v).toBeLessThanOrEqual(max);
      }
      const yearMax = maxOf(s.years.flat());
      if (yearMax > 0) expect(s.years.flat()).toContain(yearMax);
    }));
  });

  it('returns one entry per input set and never a negative max', () => {
    fc.assert(fc.property(setsArb, s => {
      const sets = build(s);
      const out = barScaleMaxes(sets, v => v, SEP);
      expect([...out.keys()]).toEqual([...sets.keys()]);
      for (const v of out.values()) expect(v).toBeGreaterThanOrEqual(0);
    }));
  });
});
