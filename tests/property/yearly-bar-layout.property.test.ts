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

const used = (m: BarMetrics, p: ReturnType<typeof planBarLayout>) =>
  m.logoW + (p.nameOutside ? 0 : m.nameW) + (p.statsOutside ? 0 : m.statsW) + p.facesWidth;

describe('planBarLayout properties', () => {
  it('what stays inside the bar fits, unless even the logo alone overflows', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      expect(used(m, p) <= m.barWidth - 12 || m.logoW > m.barWidth - 12 || (p.nameOutside && p.statsOutside && !p.showFaces)).toBe(true);
    }));
  });
  it('stats only leave the bar after the name has', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      if (p.statsOutside) expect(p.nameOutside).toBe(true);
    }));
  });
  it('photos are kept (clipped if needed) unless under the minimum slice', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      expect(p.showFaces).toBe(m.facesW > 0 && m.barWidth - 12 - m.logoW >= MIN_VISIBLE_FACES_PX);
      expect(p.facesWidth).toBeLessThanOrEqual(m.facesW);
      if (p.showFaces) expect(m.logoW + p.facesWidth).toBeLessThanOrEqual(m.barWidth - 12);
    }));
  });
  it('is monotone: a wider bar never moves more out', () => {
    fc.assert(fc.property(metricsArb, fc.integer({ min: 0, max: 300 }), (m, extra) => {
      const a = planBarLayout(m);
      const b = planBarLayout({ ...m, barWidth: m.barWidth + extra });
      const rank = (p: typeof a) => (p.nameOutside ? 1 : 0) + (p.statsOutside ? 1 : 0);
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
