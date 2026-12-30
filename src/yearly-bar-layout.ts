/**
 * Layout planning for a Yearly view bar: [logo][name] ... [faces][# label].
 *
 * Pure (no DOM): the view measures natural widths and this decides what stays
 * inside the bar. When not everything fits, things move out to the right of
 * the bar in this order: the name first, then the # label, then the logo
 * (the logo only goes out to make room for photos). If the photos still do
 * not fit, the strip box keeps its place (right-aligned) and shows its left
 * part, clipped on the right (CSS justify-content: flex-start); it is hidden
 * when less than MIN_VISIBLE_FACES_PX would show. Nothing left inside is ever
 * cut: with no photos shown, the logo also goes out when it alone does not fit.
 * The logo does not go out for photos when the text outside would then run
 * past outsideRoom (the space right of the bar); the strip is clipped beside
 * it instead.
 */

/** Bar horizontal padding (6px each side), matches .yearly-view__bar. */
export const BAR_PADDING_X = 12;
/** Narrowest slice of the photo strip worth showing; below this it is hidden. */
export const MIN_VISIBLE_FACES_PX = 32;

export interface BarMetrics {
  /** Rendered bar width. 0 means no layout is available (nothing is moved). */
  barWidth: number;
  /** Logo width including its margin. */
  logoW: number;
  nameW: number;
  /** # label width including its padding. */
  statsW: number;
  /** Width of all face photos together (0 when none or not loaded yet). */
  facesW: number;
  /** Space to the right of the bar, up to the row end. Omitted means unlimited. */
  outsideRoom?: number;
}

/** Outside padding (6px), matches .yearly-view__overflow-text. */
const OUTSIDE_PADDING = 6;
/** Gap before the number outside, matches .yearly-view__overflow-stats. */
const OUTSIDE_STATS_GAP = 6;

/** Width of the text outside the bar with the name, number and (maybe) logo there. */
function outsideWidth(m: BarMetrics, withLogo: boolean): number {
  return OUTSIDE_PADDING + (withLogo ? m.logoW : 0) + m.nameW + OUTSIDE_STATS_GAP + m.statsW;
}

export interface BarPlan {
  nameOutside: boolean;
  statsOutside: boolean;
  /** The logo moves out (rendered dark beside the bar end) to make room for photos. */
  logoOutside: boolean;
  showFaces: boolean;
  /** Width of the photo strip inside the bar (clipped to the room left), 0 when hidden. */
  facesWidth: number;
}

function ladder(m: BarMetrics, facesW: number, forceNameOutside: boolean): { nameOutside: boolean; statsOutside: boolean } {
  const inner = m.barWidth - BAR_PADDING_X;
  if (!forceNameOutside && m.logoW + m.nameW + facesW + m.statsW <= inner) {
    return { nameOutside: false, statsOutside: false };
  }
  if (m.logoW + facesW + m.statsW <= inner) return { nameOutside: true, statsOutside: false };
  return { nameOutside: true, statsOutside: true };
}

export function planBarLayout(m: BarMetrics, forceNameOutside = false): BarPlan {
  const hasFaces = m.facesW > 0;
  if (m.barWidth <= 0) {
    return { nameOutside: forceNameOutside, statsOutside: false, logoOutside: false, showFaces: hasFaces, facesWidth: m.facesW };
  }
  const inner = m.barWidth - BAR_PADDING_X;
  const showFaces = hasFaces && inner >= MIN_VISIBLE_FACES_PX;
  if (!showFaces) {
    const out = ladder(m, 0, forceNameOutside);
    return { ...out, logoOutside: out.statsOutside && m.logoW > inner, showFaces: false, facesWidth: 0 };
  }
  if (m.logoW + m.facesW <= inner) {
    return { ...ladder(m, m.facesW, forceNameOutside), logoOutside: false, showFaces: true, facesWidth: m.facesW };
  }
  // Photos do not fit even with name and label out. When the logo cannot go
  // out without pushing the text past the row end, it stays and the strip is
  // clipped to the room beside it. If that slice is under the minimum, the
  // photos are dropped and the bar is planned as if it had none.
  if (m.outsideRoom !== undefined && outsideWidth(m, true) > m.outsideRoom) {
    const room = inner - m.logoW;
    if (room >= MIN_VISIBLE_FACES_PX) {
      return { nameOutside: true, statsOutside: true, logoOutside: false, showFaces: true, facesWidth: room };
    }
    const out = ladder(m, 0, forceNameOutside);
    return { ...out, logoOutside: out.statsOutside && m.logoW > inner, showFaces: false, facesWidth: 0 };
  }
  // Otherwise the logo goes too, and the strip is clipped to the whole inner
  // width if it is still too wide.
  return { nameOutside: true, statsOutside: true, logoOutside: true, showFaces: true, facesWidth: Math.min(m.facesW, inner) };
}

/**
 * Plan every bar of a cell (rows in rank order). Once one bar has its name
 * outside, every bar below it does too, so the names line up.
 */
export function planCellLayout(rows: readonly BarMetrics[]): BarPlan[] {
  const out: BarPlan[] = [];
  let forced = false;
  for (const row of rows) {
    const plan = planBarLayout(row, forced);
    if (plan.nameOutside) forced = true;
    out.push(plan);
  }
  return out;
}
