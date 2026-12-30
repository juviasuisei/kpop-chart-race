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
  it('what stays inside the bar always fits: nothing is cut', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      expect(used(m, p)).toBeLessThanOrEqual(Math.max(inner(m), 0));
    }));
  });
  it('moves things out in order: name, then label, then logo', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      if (p.statsOutside) expect(p.nameOutside).toBe(true);
      if (p.logoOutside) expect(p.statsOutside).toBe(true);
    }));
  });
  it('the logo goes out only for photos that do not fit beside it, or when it alone does not fit', () => {
    fc.assert(fc.property(metricsArb, m => {
      const p = planBarLayout(m);
      expect(p.logoOutside).toBe(p.showFaces ? m.logoW + m.facesW > inner(m) : m.logoW > inner(m));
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
  it('a logo moved out for photos never pushes the outside text past the room given', () => {
    fc.assert(fc.property(metricsArb, fc.integer({ min: 0, max: 800 }), (m0, outsideRoom) => {
      const m = { ...m0, outsideRoom };
      const p = planBarLayout(m);
      if (p.logoOutside && p.showFaces) {
        expect(6 + m.logoW + m.nameW + 6 + m.statsW).toBeLessThanOrEqual(outsideRoom);
      }
      expect(used(m, p)).toBeLessThanOrEqual(Math.max(inner(m), 0));
    }));
  });
  it('with a limited outside room, wide logos included, nothing inside is cut', () => {
    const wideArb = fc.record({
      barWidth: fc.integer({ min: 1, max: 600 }),
      logoW: fc.integer({ min: 0, max: 200 }),
      nameW: fc.integer({ min: 0, max: 200 }),
      statsW: fc.integer({ min: 0, max: 80 }),
      facesW: fc.integer({ min: 1, max: 600 }),
      outsideRoom: fc.integer({ min: 0, max: 400 }),
    });
    fc.assert(fc.property(wideArb, m => {
      expect(used(m, planBarLayout(m))).toBeLessThanOrEqual(Math.max(inner(m), 0));
    }), { numRuns: 2000 });
  });
  it('with an outside room, the outside text fits it unless flagged to wrap, and photos never push it past', () => {
    const roomArb = fc.record({
      barWidth: fc.integer({ min: 1, max: 600 }),
      logoW: fc.integer({ min: 0, max: 200 }),
      nameW: fc.integer({ min: 0, max: 200 }),
      statsW: fc.integer({ min: 0, max: 80 }),
      facesW: fc.integer({ min: 0, max: 600 }),
      outsideRoom: fc.integer({ min: 0, max: 400 }),
    });
    fc.assert(fc.property(roomArb, fc.boolean(), (m, force) => {
      const p = planBarLayout(m, force);
      const anyOut = p.nameOutside || p.statsOutside || p.logoOutside;
      const ow = anyOut ? 6 + (p.logoOutside ? m.logoW : 0) + (p.nameOutside ? m.nameW : 0) + (p.statsOutside ? 6 + m.statsW : 0) : 0;
      if (!p.outsideWrap) expect(ow).toBeLessThanOrEqual(m.outsideRoom);
      if (p.showFaces) expect(p.outsideWrap).toBeFalsy();
      expect(used(m, p)).toBeLessThanOrEqual(Math.max(inner(m), 0));
    }), { numRuns: 3000 });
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
