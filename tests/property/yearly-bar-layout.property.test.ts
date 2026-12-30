import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { planBarLayout, planCellLayout, MIN_VISIBLE_FACES_PX, type BarMetrics } from '../../src/yearly-bar-layout.ts';

const metricsArb: fc.Arbitrary<BarMetrics> = fc.record({
  barWidth: fc.integer({ min: 1, max: 1200 }),
  logoW: fc.integer({ min: 0, max: 40 }),
  nameW: fc.integer({ min: 0, max: 400 }),
  statsW: fc.integer({ min: 0, max: 120 }),
  facesW: fc.integer({ min: 0, max: 600 }),
});

const inner = (m: BarMetrics) => m.barWidth - 12;
const used = (m: BarMetrics, p: ReturnType<typeof planBarLayout>) =>
  (p.logoOutside ? 0 : m.logoW) + (p.nameOutside ? 0 : m.nameW) + (p.statsOutside ? 0 : m.statsW) + p.facesWidth;
// How much has been moved out, in priority order: name, label, logo.
const rank = (p: ReturnType<typeof planBarLayout>) =>
  (p.nameOutside ? 1 : 0) + (p.statsOutside ? 1 : 0) + (p.logoOutside ? 1 : 0);

describe('planBarLayout properties', () => {
  it('what stays inside the bar fits, unless only the logo is left and it alone overflows', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      if (used(m, p) > inner(m)) {
        expect(p.nameOutside && p.statsOutside && !p.showFaces && !p.logoOutside).toBe(true);
        expect(m.logoW).toBeGreaterThan(inner(m));
      }
    }));
  });
  it('moves things out in order: name, then label, then logo', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      if (p.statsOutside) expect(p.nameOutside).toBe(true);
      if (p.logoOutside) expect(p.statsOutside).toBe(true);
    }));
  });
  it('the logo goes out only to make room for photos that do not fit beside it', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      expect(p.logoOutside).toBe(p.showFaces && m.logoW + m.facesW > inner(m));
    }));
  });
  it('photos are kept (clipped if needed) unless under the minimum slice', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      expect(p.showFaces).toBe(m.facesW > 0 && inner(m) >= MIN_VISIBLE_FACES_PX);
      expect(p.facesWidth).toBeLessThanOrEqual(m.facesW);
      if (p.showFaces) expect(p.facesWidth).toBe(Math.min(m.facesW, p.logoOutside ? inner(m) : inner(m) - m.logoW));
    }));
  });
  it('is monotone: a wider bar never moves more out', () => {
    fc.assert(fc.property(metricsArb, fc.integer({ min: 0, max: 300 }), (m, extra) => {
      const a = planBarLayout(m);
      const b = planBarLayout({ ...m, barWidth: m.barWidth + extra });
      if (a.showFaces === b.showFaces) expect(rank(b)).toBeLessThanOrEqual(rank(a));
    }));
  });
});

describe('planCellLayout properties', () => {
  it('name-outside is sticky down the rows', () => {
    fc.assert(fc.property(fc.array(metricsArb, { minLength: 1, maxLength: 12 }), rows => {
      const flags = planCellLayout(rows).map(p => p.nameOutside);
      const first = flags.indexOf(true);
      if (first >= 0) expect(flags.slice(first).every(Boolean)).toBe(true);
    }));
  });
});
