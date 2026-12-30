/**
 * Bar scale for the Yearly view grid: the value that maps to a full-width
 * bar, per set of bars (All-Time and each year).
 *
 * "shared" gives every set the same maximum (the largest value shown in any
 * set), so bars compare across years. Kept as its own pure function so a
 * per-set scale can be added as another mode without touching the views.
 */
export type BarScaleMode = "shared";

export function barScaleMaxes<K, T>(
  sets: ReadonlyMap<K, readonly T[]>,
  valueOf: (item: T) => number,
  _mode: BarScaleMode,
): Map<K, number> {
  let globalMax = 0;
  for (const items of sets.values()) {
    for (const item of items) {
      const v = valueOf(item);
      if (v > globalMax) globalMax = v;
    }
  }
  const out = new Map<K, number>();
  for (const key of sets.keys()) out.set(key, globalMax);
  return out;
}
