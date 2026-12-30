import { describe, it, expect } from 'vitest';
import { barScaleMaxes } from '../../src/yearly-scale.ts';

describe('barScaleMaxes (All-Time separate, years share one scale)', () => {
  it('gives a separate set its own max and the other sets the max over those sets only', () => {
    const sets = new Map<string, number[]>([['all-time', [10, 4]], ['2026', [3]], ['2025', [7, 2]]]);
    const out = barScaleMaxes(sets, v => v, new Set(['all-time']));
    expect([...out.entries()]).toEqual([['all-time', 10], ['2026', 7], ['2025', 7]]);
  });

  it('year scale ignores All-Time even when All-Time is smaller', () => {
    // A pinned row can put a larger value in a year than in the All-Time top 10.
    const sets = new Map<string, number[]>([['all-time', [5]], ['2026', [9]], ['2025', [1]]]);
    const out = barScaleMaxes(sets, v => v, new Set(['all-time']));
    expect(out.get('all-time')).toBe(5);
    expect(out.get('2026')).toBe(9);
    expect(out.get('2025')).toBe(9);
  });

  it('with no separate sets, every set shares the largest value (single-year view)', () => {
    const sets = new Map<string, number[]>([['2025', [7, 2]]]);
    const out = barScaleMaxes(sets, v => v, new Set());
    expect(out.get('2025')).toBe(7);
  });

  it('is 0 for empty sets (bars get width 0, not NaN)', () => {
    const out = barScaleMaxes(new Map([['all-time', [] as number[]], ['2026', [] as number[]]]), v => v, new Set(['all-time']));
    expect(out.get('all-time')).toBe(0);
    expect(out.get('2026')).toBe(0);
  });
});
