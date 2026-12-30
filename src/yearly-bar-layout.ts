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
 * With an outsideRoom (the space right of the bar, up to the row end), only
 * what fits there moves out for photos; the strip is clipped to what is left
 * inside instead, and dropped below the minimum slice. Text left outside
 * that is still wider than the room is flagged to wrap (outsideWrap).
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

/** Width of the text outside the bar for what the plan moves out (0 when nothing). */
function outsideWidthOf(m: BarMetrics, p: { nameOutside: boolean; statsOutside: boolean; logoOutside: boolean }): number {
  if (!p.nameOutside && !p.statsOutside && !p.logoOutside) return 0;
  return OUTSIDE_PADDING + (p.logoOutside ? m.logoW : 0) + (p.nameOutside ? m.nameW : 0) + (p.statsOutside ? OUTSIDE_STATS_GAP + m.statsW : 0);
}

/** Flag the plan to wrap when its outside text is wider than the room. */
function withWrap(m: BarMetrics, p: BarPlan): BarPlan {
  return m.outsideRoom !== undefined && outsideWidthOf(m, p) > m.outsideRoom ? { ...p, outsideWrap: true } : p;
}

export interface BarPlan {
  nameOutside: boolean;
  statsOutside: boolean;
  /** The logo moves out (rendered dark beside the bar end) to make room for photos. */
  logoOutside: boolean;
  showFaces: boolean;
  /** Width of the photo strip inside the bar (clipped to the room left), 0 when hidden. */
  facesWidth: number;
  /** The text outside is wider than outsideRoom: wrap it to that width. Set only when true. */
  outsideWrap?: true;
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
  const noPhotos = (): BarPlan => {
    const out = ladder(m, 0, forceNameOutside);
    return withWrap(m, { ...out, logoOutside: out.statsOutside && m.logoW > inner, showFaces: false, facesWidth: 0 });
  };
  if (!hasFaces || inner < MIN_VISIBLE_FACES_PX) return noPhotos();

  // Stages, in move-out order: nothing, name, name + label, name + label + logo.
  const stages = [
    { nameOutside: false, statsOutside: false, logoOutside: false },
    { nameOutside: true, statsOutside: false, logoOutside: false },
    { nameOutside: true, statsOutside: true, logoOutside: false },
    { nameOutside: true, statsOutside: true, logoOutside: true },
  ].slice(forceNameOutside ? 1 : 0);
  const insideText = (st: (typeof stages)[number]) =>
    (st.logoOutside ? 0 : m.logoW) + (st.nameOutside ? 0 : m.nameW) + (st.statsOutside ? 0 : m.statsW);
  // A stage is possible when its text inside fits the bar and its text
  // outside fits the room right of the bar (unlimited when unknown).
  const possible = stages.filter(st => insideText(st) <= inner && (m.outsideRoom === undefined || outsideWidthOf(m, st) <= m.outsideRoom));
  // Fewest moves with the whole strip shown.
  const whole = possible.find(st => insideText(st) + m.facesW <= inner);
  if (whole) return { ...whole, showFaces: true, facesWidth: m.facesW };
  // Otherwise the most moved out the room allows, the strip clipped to the rest.
  const most = possible[possible.length - 1];
  if (most) {
    const room = inner - insideText(most);
    if (room >= MIN_VISIBLE_FACES_PX) return { ...most, showFaces: true, facesWidth: Math.min(m.facesW, room) };
  }
  // No slice of photos fits beside the text: plan the bar as having none.
  return noPhotos();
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
