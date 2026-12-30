import { describe, it, expect } from 'vitest';
import { barScaleMaxes } from '../../src/yearly-scale.ts';

describe('barScaleMaxes (shared scale across sets)', () => {
  it('gives every set the largest value of all sets', () => {
    const sets = new Map<string, number[]>([['all-time', [10, 4]], ['2026', [3]], ['2025', [7, 2]]]);
    const out = barScaleMaxes(sets, v => v, 'shared');
    expect([...out.entries()]).toEqual([['all-time', 10], ['2026', 10], ['2025', 10]]);
  });
  it('is 0 for empty input (bars get width 0, not NaN)', () => {
    const out = barScaleMaxes(new Map([['2026', [] as number[]]]), v => v, 'shared');
    expect(out.get('2026')).toBe(0);
  });
});
