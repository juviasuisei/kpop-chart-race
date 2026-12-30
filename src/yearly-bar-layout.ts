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
  // Photos do not fit even with name and label out: the logo goes too, and
  // the strip is clipped to the whole inner width if it is still too wide.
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
