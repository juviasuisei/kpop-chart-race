/**
 * Bar scale for the Yearly view grid: the value that maps to a full-width
 * bar, per set of bars (All-Time and each year).
 *
 * Each key in `separateKeys` (the All-Time set) gets its own scale: the
 * largest value in that set. Every other set (the single years) shares one
 * scale: the largest value over all of those sets, so years compare with
 * each other but not with All-Time. mercurje: "All-Time separate, years
 * share one". Used by the Artists and Songs grids for every metric; the
 * treemap does not use it.
 */
export function barScaleMaxes<K, T>(
  sets: ReadonlyMap<K, readonly T[]>,
  valueOf: (item: T) => number,
  separateKeys: ReadonlySet<K>,
): Map<K, number> {
  const maxIn = (items: readonly T[]) => {
    let m = 0;
    for (const item of items) {
      const v = valueOf(item);
      if (v > m) m = v;
    }
    return m;
  };
  let sharedMax = 0;
  for (const [key, items] of sets) {
    if (!separateKeys.has(key)) sharedMax = Math.max(sharedMax, maxIn(items));
  }
  const out = new Map<K, number>();
  for (const [key, items] of sets) {
    out.set(key, separateKeys.has(key) ? maxIn(items) : sharedMax);
  }
  return out;
}
