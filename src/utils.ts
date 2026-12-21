/**
 * Utility functions for the K-Pop Chart Race application.
 * Pure functions for interpolation, formatting, layout, filtering, and date mapping.
 */

import type { DataStore, RankedEntry } from "./models.ts";
import type { ZoomLevel } from "./types.ts";

/**
 * Generate a data-URI SVG that renders the given text as a white label,
 * matching the style of hand-crafted text logos (e.g. annyeong.svg).
 * Used as a fallback when an artist's logo SVG file is missing.
 * Prefers koreanName (native name) when available, otherwise uses the English name.
 */
export function generateFallbackLogoDataUri(name: string): string {
  // Scale font size down for longer names so text fits in the 200×200 viewBox
  const len = name.length;
  let fontSize: number;
  if (len <= 3) fontSize = 64;
  else if (len <= 5) fontSize = 48;
  else if (len <= 8) fontSize = 36;
  else if (len <= 12) fontSize = 28;
  else fontSize = 22;

  // Escape XML special chars in the name
  const escaped = name
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">` +
    `<text x="100" y="110" font-family="sans-serif" font-size="${fontSize}" font-weight="bold" fill="#fff" text-anchor="middle" dominant-baseline="middle">${escaped}</text>` +
    `</svg>`;

  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Linear interpolation between two values.
 * Returns start + (end - start) * t.
 */
export function tween(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

/**
 * Convert a positive integer to an ordinal generation string.
 * E.g., 1 → "1st Gen", 2 → "2nd Gen", 3 → "3rd Gen", 4 → "4th Gen".
 */
export function toRomanNumeral(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  const suffix = s[(v - 20) % 10] || s[v] || s[0];
  return `${n}${suffix} Gen`;
}

/**
 * Compute proportional bar width as a percentage (0–100).
 * Caps at 85% so the value label beside the bar always remains visible.
 * Returns 0 when maxCumulativeValue is 0.
 */
export function computeBarWidth(
  cumulativeValue: number,
  maxCumulativeValue: number,
): number {
  if (maxCumulativeValue === 0) return 0;
  return (cumulativeValue / maxCumulativeValue) * 85;
}

/**
 * Filter ranked entries by zoom level.
 * Returns top-10 entries when zoomLevel is 10, or all entries when "all".
 */
export function filterByZoom(
  entries: RankedEntry[],
  zoomLevel: ZoomLevel,
): RankedEntry[] {
  if (zoomLevel === "all") return entries;
  return entries.slice(0, zoomLevel);
}

/**
 * Map a scrubber position (integer index) to the date at that index
 * in the sorted dates array. Clamps to valid range [0, dates.length - 1].
 */
export function positionToDate(position: number, dates: string[]): string {
  const clamped = Math.max(0, Math.min(position, dates.length - 1));
  return dates[clamped];
}


/**
 * Return the YYYY-MM-DD date string N days before the given date.
 * Uses Date arithmetic which handles leap years correctly.
 */
export function dateMinusDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00");
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Check if an artist has any DailyValueEntry within [cutoffDate, snapshotDate].
 * Scans all releases for any dailyValues key in the date range.
 */
export function hasRecentActivity(
  artistId: string,
  cutoffDate: string,
  snapshotDate: string,
  dataStore: DataStore,
): boolean {
  const artist = dataStore.artists.get(artistId);
  if (!artist) return false;

  for (const release of artist.releases) {
    for (const dateKey of release.dailyValues.keys()) {
      if (dateKey >= cutoffDate && dateKey <= snapshotDate) {
        return true;
      }
    }
  }
  return false;
}

/** Number of days without chart activity before an artist is considered inactive. */
export const INACTIVE_WINDOW_DAYS = 3;

/**
 * Filter entries by zoom level with a 3-day activity check for zoom 10.
 *
 * Rules:
 * - Always show #1.
 * - Include all active artists (activity in last 3 days).
 * - For each included artist, also include the entry immediately above it
 *   (its "goalpost" — the next target to chase). This chains: if rank 10
 *   is a goalpost for rank 11, then rank 9 becomes a goalpost for rank 10.
 * - Slots are contiguous — no visual gaps.
 * - Backfill with entries by rank if fewer than 10 qualify.
 * At zoom "all", returns all entries unchanged.
 */
export function filterByActivity(
  entries: RankedEntry[],
  snapshotDate: string,
  dataStore: DataStore,
  zoomLevel: ZoomLevel,
): RankedEntry[] {
  if (zoomLevel !== 10) return filterByZoom(entries, zoomLevel);
  if (entries.length === 0) return [];

  const cutoff = dateMinusDays(snapshotDate, INACTIVE_WINDOW_DAYS);

  const isActive = (e: RankedEntry) =>
    hasRecentActivity(e.artistId, cutoff, snapshotDate, dataStore);

  // Always include rank 1
  // Include all active artists
  // For each active, include the inactive entry immediately above as goalpost
  // Backfill remaining slots with inactive by rank
  const include = new Array(entries.length).fill(false);

  // Rank 1 always included
  include[0] = true;

  // Include all active entries
  for (let i = 0; i < entries.length; i++) {
    if (isActive(entries[i])) {
      include[i] = true;
    }
  }

  // Goalpost: for each included entry, if the entry immediately above is
  // inactive and not yet included, mark it as a goalpost candidate.
  // Only apply goalpost logic when there are more than 10 entries —
  // if everyone fits in 10 regular slots, no goalposts are needed.
  const goalpostIndices = new Set<number>();
  if (entries.length > 10) {
    for (let i = 1; i < entries.length; i++) {
      if (include[i] && !include[i - 1] && !isActive(entries[i - 1])) {
        goalpostIndices.add(i - 1);
        // Also include the goalpost so it chains (goalpost of goalpost)
        include[i - 1] = true;
      }
    }
  }

  // Build the 10 regular (non-goalpost) entries first
  const regulars: RankedEntry[] = [];
  for (let i = 0; i < entries.length; i++) {
    if (regulars.length >= 10) break;
    if (include[i] && !goalpostIndices.has(i)) {
      regulars.push({ ...entries[i], isGoalpost: false });
    }
  }

  // Backfill with inactive by rank if fewer than 10 regulars
  if (regulars.length < 10) {
    for (let i = 0; i < entries.length; i++) {
      if (regulars.length >= 10) break;
      if (!include[i] && !goalpostIndices.has(i)) {
        regulars.push({ ...entries[i], isGoalpost: false });
      }
    }
  }

  // Sort regulars by rank
  regulars.sort((a, b) => a.rank - b.rank);

  // Now insert goalposts between regular entries (not after the last one)
  const regularRanks = new Set(regulars.map(r => r.rank));
  const result: RankedEntry[] = [];
  for (let ri = 0; ri < regulars.length; ri++) {
    const reg = regulars[ri];
    // Check if there's a goalpost that sits immediately above this regular entry
    // (i.e., the entry at rank reg.rank - 1 is a goalpost, and it's between this
    // regular and the previous regular)
    const regIdx = entries.findIndex(e => e.artistId === reg.artistId);
    if (regIdx > 0 && goalpostIndices.has(regIdx - 1)) {
      const gpEntry = entries[regIdx - 1];
      // Only insert if the goalpost isn't already a regular entry
      if (!regularRanks.has(gpEntry.rank)) {
        result.push({ ...gpEntry, isGoalpost: true });
      }
    }
    result.push(reg);
  }

  return result;
}

/**
 * Compute standard competition ranks (1-based) for an already-sorted array.
 *
 * Entries with an equal value (per `valueOf`) share the same rank, and the
 * next distinct value takes the rank of its position — skipping the tied
 * slots. E.g. values [100, 90, 90, 80] → ranks [1, 2, 2, 4].
 *
 * The input MUST already be sorted in the display order (typically value
 * descending). Returns a parallel array of ranks, one per input entry.
 */
export function competitionRanks<T>(
  sorted: T[],
  valueOf: (entry: T) => number,
): number[] {
  const ranks: number[] = [];
  let rank = 0;
  let prevValue: number | null = null;
  for (let i = 0; i < sorted.length; i++) {
    const value = valueOf(sorted[i]);
    if (prevValue === null || value !== prevValue) {
      rank = i + 1;
      prevValue = value;
    }
    ranks.push(rank);
  }
  return ranks;
}

/**
 * Render a win COUNT with the right noun: "1 win", "0 wins", "2 wins".
 * Use for every place a number of wins is shown. Not for the "Wins" stat
 * label or metric toggle, which name a quantity rather than state one.
 */
export function formatWinCount(count: number): string {
  return `${count} ${count === 1 ? "win" : "wins"}`;
}

/** Line-chart end label second line: "12,345 · 3 wins" (wins omitted at 0). */
export function formatLineStats(value: number, wins: number): string {
  return wins > 0
    ? `${value.toLocaleString()} \u00B7 ${formatWinCount(wins)}`
    : `${value.toLocaleString()}`;
}

/** Parsed "Name [Act A \u2022 Act B]" artist name. `raw` is the bracket text as written. */
export interface AssociatedActs {
  base: string;
  acts: string[];
  raw: string;
}

/**
 * Split a trailing "[Act A \u2022 Act B]" off an artist name. The bracket must
 * be the last thing in the name; acts are separated by a bullet (U+2022); a
 * "/" inside an act name is not a separator. A name with no trailing bracket
 * returns no acts.
 */
export function parseAssociatedActs(name: string): AssociatedActs {
  const none: AssociatedActs = { base: name, acts: [], raw: "" };
  const trimmed = name.trimEnd();
  if (!trimmed.endsWith("]")) return none;
  const open = trimmed.lastIndexOf("[");
  if (open < 0) return none;
  const inner = trimmed.slice(open + 1, -1);
  if (inner.includes("]")) return none;
  const acts = inner.split("\u2022").map((s) => s.trim()).filter((s) => s.length > 0);
  if (acts.length === 0) return none;
  return { base: trimmed.slice(0, open).trimEnd(), acts, raw: trimmed.slice(open) };
}

/** "+1 more", "+3 more": the remainder note for a shortened act list. */
export function formatMoreActs(remaining: number): string {
  return `+${remaining} more`;
}

/**
 * Compact display name for every view except the artist detail page:
 * with more than one associated act, "Name [First (+N more)]". Names with
 * zero or one act are returned unchanged.
 */
export function shortenAssociatedActs(name: string): string {
  const { base, acts } = parseAssociatedActs(name);
  if (acts.length < 2) return name;
  const bracket = `[${acts[0]} (${formatMoreActs(acts.length - 1)})]`;
  return base ? `${base} ${bracket}` : bracket;
}
