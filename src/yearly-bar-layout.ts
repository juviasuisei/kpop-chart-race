/**
 * Layout planning for a Yearly view bar: [logo][name] ... [faces][# label].
 *
 * Pure (no DOM): the view measures natural widths and this decides what stays
 * inside the bar. When not everything fits, the name moves out to the right
 * of the bar first, then the # label too. Face photos stay inside the bar.
 * When the whole strip is wider than the room next to the logo it is clipped
 * on its left (the rightmost faces stay visible); it is only hidden when less
 * than MIN_VISIBLE_FACES_PX would remain.
 */

/** Bar horizontal padding (6px each side), matches .yearly-view__bar. */
export const BAR_PADDING_X = 12;
/** Photos are scaled to the bar height minus this many px (gap at the top). */
export const PHOTO_TOP_GAP_PX = 2;
/** Narrowest slice of the photo strip worth showing; below this it is hidden. */
export const MIN_VISIBLE_FACES_PX = 24;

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
}

export interface BarPlan {
  nameOutside: boolean;
  statsOutside: boolean;
  showFaces: boolean;
  /** Width of the photo strip inside the bar (clipped to the room left), 0 when hidden. */
  facesWidth: number;
}

/** Photo height for a bar of the given height: bar height - 2px. */
export function photoHeightFor(barHeight: number): number {
  return Math.max(0, barHeight - PHOTO_TOP_GAP_PX);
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
    return { nameOutside: forceNameOutside, statsOutside: false, showFaces: hasFaces, facesWidth: m.facesW };
  }
  const avail = m.barWidth - BAR_PADDING_X - m.logoW;
  const showFaces = hasFaces && avail >= MIN_VISIBLE_FACES_PX;
  const facesWidth = showFaces ? Math.min(m.facesW, avail) : 0;
  return { ...ladder(m, facesWidth, forceNameOutside), showFaces, facesWidth };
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
