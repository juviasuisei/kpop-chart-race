import { describe, it, expect } from 'vitest';
import { planBarLayout, planCellLayout, MIN_VISIBLE_FACES_PX, type BarMetrics } from '../../src/yearly-bar-layout.ts';

// inner width = barWidth - 12 (6px padding each side)
const m = (over: Partial<BarMetrics>): BarMetrics => ({ barWidth: 412, logoW: 30, nameW: 100, statsW: 50, facesW: 0, ...over });
const plan = (nameOutside: boolean, statsOutside: boolean, logoOutside: boolean, showFaces: boolean, facesWidth: number) =>
  ({ nameOutside, statsOutside, logoOutside, showFaces, facesWidth });

describe('planBarLayout', () => {
  it('keeps everything inside when it fits', () => {
    expect(planBarLayout(m({ facesW: 100 }))).toEqual(plan(false, false, false, true, 100));
  });
  it('bumps the name out first, keeping the stats label inside', () => {
    // inner 400: 30+100+250+50=430 > 400; without name 30+250+50=330 fits
    expect(planBarLayout(m({ facesW: 250 }))).toEqual(plan(true, false, false, true, 250));
  });
  it('then moves the stats label out too', () => {
    // inner 400: 30+350+50 = 430 > 400; 30+350 fits
    expect(planBarLayout(m({ facesW: 350 }))).toEqual(plan(true, true, false, true, 350));
  });
  it('then moves the logo out when the photos still lack room', () => {
    // inner 400: 30+390 = 420 > 400; photos alone (390) fit
    expect(planBarLayout(m({ facesW: 390 }))).toEqual(plan(true, true, true, true, 390));
  });
  it('clips a strip wider than the whole bar, with name, label and logo outside', () => {
    expect(planBarLayout(m({ facesW: 500 }))).toEqual(plan(true, true, true, true, 400));
  });
  it('hides the photos when less than 32px of them would show', () => {
    expect(MIN_VISIBLE_FACES_PX).toBe(32);
    // inner 28 < 32: photos hidden; logo 30 does not fit either, so it goes out too
    expect(planBarLayout(m({ barWidth: 40, facesW: 100 }))).toEqual(plan(true, true, true, false, 0));
    // inner 31 < 32: photos hidden; logo 30 fits and stays inside
    expect(planBarLayout(m({ barWidth: 43, facesW: 100 }))).toEqual(plan(true, true, false, false, 0));
    // inner 32: logo out, photos clipped to 32
    expect(planBarLayout(m({ barWidth: 44, facesW: 100 }))).toEqual(plan(true, true, true, true, 32));
  });
  it('without photos, moves the logo out only when the logo alone does not fit', () => {
    expect(planBarLayout(m({ barWidth: 100 }))).toEqual(plan(true, false, false, false, 0));
    expect(planBarLayout(m({ barWidth: 60 }))).toEqual(plan(true, true, false, false, 0));
    expect(planBarLayout(m({ barWidth: 42 }))).toEqual(plan(true, true, false, false, 0));
    expect(planBarLayout(m({ barWidth: 41 }))).toEqual(plan(true, true, true, false, 0));
    expect(planBarLayout(m({ barWidth: 20 }))).toEqual(plan(true, true, true, false, 0));
  });
  it('keeps the logo inside, clipping the photos, when moving it out would push the text past the row end', () => {
    // inner 400: 30+390 > 400, so the logo would go out. Outside it needs
    // 6 + 30 + 100 + 6 + 50 = 192; with only 170 of room it stays inside and
    // the photos get the 370 left beside it.
    expect(planBarLayout(m({ facesW: 390, outsideRoom: 170 }))).toEqual(plan(true, true, false, true, 370));
    // With room for it, the logo still goes out.
    expect(planBarLayout(m({ facesW: 390, outsideRoom: 192 }))).toEqual(plan(true, true, true, true, 390));
    // Kept inside, a slice under 32px is hidden instead: inner 60 - logo 30 = 30.
    expect(planBarLayout(m({ barWidth: 72, facesW: 100, outsideRoom: 100 }))).toEqual({ ...plan(true, true, false, false, 0), outsideWrap: true });
  });
  it('never keeps a logo wider than the bar inside when the outside room is short', () => {
    // inner 40 < logo 60: no slice beside it, so this is the no-photos plan and the logo goes out
    expect(planBarLayout(m({ barWidth: 52, logoW: 60, facesW: 200, outsideRoom: 50 }))).toEqual({ ...plan(true, true, true, false, 0), outsideWrap: true });
  });
  it('keeps name and number inside when the photos it gave up for are hidden', () => {
    // inner 200: logo 170 + photos 100 > 200, outside text 202 > room 20, slice 30 < 32 hidden;
    // without photos 170 + 10 + 10 fits, so nothing moves out
    expect(planBarLayout(m({ barWidth: 212, logoW: 170, nameW: 10, statsW: 10, facesW: 100, outsideRoom: 20 })))
      .toEqual(plan(false, false, false, false, 0));
  });
  it('keeps name and number inside a full-width bar, clipping the photos, when there is no room outside', () => {
    // inner 400: 30 + 100 + 300 + 50 = 480 does not fit, but outside there is 0px of room,
    // so the text stays and the photos get the 220 left.
    expect(planBarLayout(m({ facesW: 300, outsideRoom: 0 }))).toEqual(plan(false, false, false, true, 220));
  });
  it('moves out only what the outside room can hold, the rest of the room going to the photos', () => {
    // inner 400, room 120: the name (6+100) fits outside, the number would not (6+100+6+50).
    expect(planBarLayout(m({ facesW: 360, outsideRoom: 120 }))).toEqual(plan(true, false, false, true, 320));
  });
  it('flags the outside text to wrap when it is wider than the room (no photos, like G-DRAGON)', () => {
    // inner 88: the name goes out (30+50 fits), and 6+100 > 60 of room.
    expect(planBarLayout(m({ barWidth: 100, outsideRoom: 60 }))).toEqual({ ...plan(true, false, false, false, 0), outsideWrap: true });
    // With room for it, no wrap.
    const p = planBarLayout(m({ barWidth: 100, outsideRoom: 200 }));
    expect(p).toEqual(plan(true, false, false, false, 0));
    expect(p.outsideWrap).toBeUndefined();
  });
  it('does nothing when there is no layout (width 0)', () => {
    expect(planBarLayout(m({ barWidth: 0, facesW: 300 }))).toEqual(plan(false, false, false, true, 300));
  });
  it('forceNameOutside moves the name out even when it fits', () => {
    expect(planBarLayout(m({}), true)).toEqual(plan(true, false, false, false, 0));
  });
});

describe('planCellLayout', () => {
  it('once a row has its name outside, every row below does too', () => {
    const plans = planCellLayout([m({}), m({ barWidth: 100 }), m({})]);
    expect(plans.map(p => p.nameOutside)).toEqual([false, true, true]);
  });
});
