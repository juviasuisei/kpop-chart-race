import { describe, it, expect } from 'vitest';
import { planBarLayout, planCellLayout, photoHeightFor, MIN_VISIBLE_FACES_PX, type BarMetrics } from '../../src/yearly-bar-layout.ts';

// inner width = barWidth - 12 (6px padding each side)
const m = (over: Partial<BarMetrics>): BarMetrics => ({ barWidth: 412, logoW: 30, nameW: 100, statsW: 50, facesW: 0, ...over });

describe('planBarLayout', () => {
  it('keeps everything inside when it fits', () => {
    expect(planBarLayout(m({ facesW: 100 }))).toEqual({ nameOutside: false, statsOutside: false, showFaces: true, facesWidth: 100 });
  });
  it('bumps the name out first, keeping the stats label inside', () => {
    // inner 400: 30+100+250+50=430 > 400; without name 30+250+50=330 fits
    expect(planBarLayout(m({ facesW: 250 }))).toEqual({ nameOutside: true, statsOutside: false, showFaces: true, facesWidth: 250 });
  });
  it('then moves the stats label out too', () => {
    // inner 400: 30+350+50 = 430 > 400; 30+350 fits
    expect(planBarLayout(m({ facesW: 350 }))).toEqual({ nameOutside: true, statsOutside: true, showFaces: true, facesWidth: 350 });
  });
  it('clips a strip wider than the room, keeping both name and label outside', () => {
    // inner 400, avail 370: 500 -> clipped to 370
    expect(planBarLayout(m({ facesW: 500 }))).toEqual({ nameOutside: true, statsOutside: true, showFaces: true, facesWidth: 370 });
  });
  it('hides the photos when almost nothing would remain, then uses the no-photo ladder', () => {
    // inner 28, avail -2
    const p = planBarLayout(m({ barWidth: 40, facesW: 100 }));
    expect(p.showFaces).toBe(false);
    expect(p.facesWidth).toBe(0);
    // inner 80, avail 50 >= MIN
    expect(planBarLayout(m({ barWidth: 92, facesW: 100 })).showFaces).toBe(true);
    // inner 50, avail 20 < MIN
    expect(MIN_VISIBLE_FACES_PX).toBe(24);
    expect(planBarLayout(m({ barWidth: 62, facesW: 100 })).showFaces).toBe(false);
  });
  it('without photos the name still goes out before the stats', () => {
    expect(planBarLayout(m({ barWidth: 100 }))).toEqual({ nameOutside: true, statsOutside: false, showFaces: false, facesWidth: 0 });
    expect(planBarLayout(m({ barWidth: 60 }))).toEqual({ nameOutside: true, statsOutside: true, showFaces: false, facesWidth: 0 });
  });
  it('does nothing when there is no layout (width 0)', () => {
    expect(planBarLayout(m({ barWidth: 0, facesW: 300 }))).toEqual({ nameOutside: false, statsOutside: false, showFaces: true, facesWidth: 300 });
  });
  it('forceNameOutside moves the name out even when it fits', () => {
    expect(planBarLayout(m({}), true)).toEqual({ nameOutside: true, statsOutside: false, showFaces: false, facesWidth: 0 });
  });
});

describe('planCellLayout', () => {
  it('once a row has its name outside, every row below does too', () => {
    const plans = planCellLayout([m({}), m({ barWidth: 100 }), m({})]);
    expect(plans.map(p => p.nameOutside)).toEqual([false, true, true]);
  });
});

describe('photoHeightFor', () => {
  it('is the bar height minus 2px, never negative', () => {
    expect(photoHeightFor(36)).toBe(34);
    expect(photoHeightFor(1)).toBe(0);
  });
});
