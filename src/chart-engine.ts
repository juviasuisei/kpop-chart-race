/**
 * ChartEngine — pure computation module for cumulative values, rankings,
 * and featured releases. No DOM access.
 */

import type { DailyValueEntry, FilterState } from "./types.ts";
import type { DataStore, ParsedArtist, ChartSnapshot, RankedEntry, FeaturedReleaseInfo } from "./models.ts";
import { resolveArtists } from "./co-artist-resolver.ts";
import { toRomanNumeral, shortenAssociatedActs } from "./utils.ts";

/**
 * Compute the daily performance value for an artist on a given date.
 * This is the sum of all release `.value` fields for that date.
 */
export function computeDailyValue(artist: ParsedArtist, date: string): number {
  let total = 0;
  for (const release of artist.releases) {
    const entry = release.dailyValues.get(date);
    if (entry) {
      total += entry.value;
    }
  }
  return total;
}

/**
 * Compute the cumulative value for an artist from startDate through the given date.
 * Sums daily performance values across all dates in the sorted dates array up to
 * and including `date`.
 */
export function computeCumulativeValue(
  artist: ParsedArtist,
  date: string,
  dates: string[],
): number {
  let cumulative = 0;
  for (const d of dates) {
    if (d > date) break;
    cumulative += computeDailyValue(artist, d);
  }
  return cumulative;
}

/**
 * Compute the cumulative value for an artist from startDate through the given date,
 * filtered by source. When source is "all", sums everything (same as computeCumulativeValue).
 * When source is a specific ChartSource, only sums dailyValues entries whose `.source` matches.
 */
export function computeCumulativeValueFiltered(
  artist: ParsedArtist,
  date: string,
  dates: string[],
  source: string,
): number {
  if (source === "all") {
    return computeCumulativeValue(artist, date, dates);
  }
  let cumulative = 0;
  for (const d of dates) {
    if (d > date) break;
    for (const release of artist.releases) {
      const entry = release.dailyValues.get(d);
      if (entry && entry.source === source) {
        cumulative += entry.value;
      }
    }
  }
  return cumulative;
}

/**
 * Count total chart wins for an artist up to and including the given date.
 */
export function computeTotalWins(
  artistId: string,
  date: string,
  dataStore: DataStore,
): number {
  let total = 0;
  for (const [d, sourceMap] of dataStore.chartWins) {
    if (d > date) continue;
    for (const [, winData] of sourceMap) {
      if (winData.artistIds.includes(artistId)) {
        total++;
      }
    }
  }
  return total;
}

/**
 * Compute the total number of chart wins for a specific release
 * up to and including the given date.
 *
 * Uses binary search on the pre-computed `releaseWinDates` for efficient lookup.
 *
 * @param releaseKey - Composite key in format `${artistId}::${releaseId}`
 * @param date - The cutoff date (inclusive, YYYY-MM-DD)
 * @param dataStore - The loaded DataStore with releaseWinDates and artists
 * @returns The cumulative win count for this release
 */
export function computeReleaseWins(
  releaseKey: string,
  date: string,
  dataStore: DataStore,
): number {
  // Validate releaseKey format
  const separatorIndex = releaseKey.indexOf("::");
  if (separatorIndex === -1) return 0;

  const primaryArtistId = releaseKey.substring(0, separatorIndex);
  const releaseId = releaseKey.substring(separatorIndex + 2);
  if (!primaryArtistId || !releaseId) return 0;

  // Graceful fallback if releaseWinDates is not populated
  if (!dataStore.releaseWinDates) return 0;

  // Look up the artist to get the release's artistIds (co-artists)
  const artist = dataStore.artists.get(primaryArtistId);
  if (!artist) return 0;

  const release = artist.releases.find((r) => r.id === releaseId);
  if (!release) return 0;

  // For each credited artist, count wins from their releaseKey
  let total = 0;
  for (const creditedArtistId of release.artistIds) {
    const key = `${creditedArtistId}::${releaseId}`;
    const winDates = dataStore.releaseWinDates.get(key);
    if (!winDates || winDates.length === 0) continue;

    // Binary search: count entries ≤ date
    total += upperBound(winDates, date);
  }

  return total;
}

/**
 * Did this specific release win a chart show on `date`?
 *
 * Win credit belongs to the release (song), never to every release of the
 * winning artist: `chartWins` is keyed by artist, so it cannot tell sibling
 * songs apart. `releaseWinDates` is the per-release record.
 *
 * @param sourceFilter - "all", or a chart source the win must have happened on
 * @returns the win's source and crown level, or undefined if the release did not win
 */
export function getReleaseWinOnDate(
  dataStore: DataStore,
  artistId: string,
  releaseId: string,
  date: string,
  sourceFilter: string = "all",
): { source: string; crownLevel: number } | undefined {
  if (!dataStore.releaseWinDates?.get(`${artistId}::${releaseId}`)?.includes(date)) return undefined;
  const release = dataStore.artists.get(artistId)?.releases.find((r) => r.id === releaseId);
  const dv = release?.dailyValues.get(date);
  if (!dv) return undefined;
  if (sourceFilter !== "all" && dv.source !== sourceFilter) return undefined;
  const crownLevel = dataStore.chartWins.get(date)?.get(dv.source)?.crownLevels.get(artistId) ?? 1;
  return { source: dv.source, crownLevel };
}

/**
 * Which of an artist's songs is credited with the artist's win on one show/day?
 *
 * `chartWins` is keyed by artist, so it only says the artist won. The song is the one
 * `releaseWinDates` records (see getReleaseWinOnDate). When that per-release record is
 * absent, fall back to the artist's highest-scoring song on that show (first one on a
 * tie), which is the song computeChartWins would have recorded.
 *
 * @returns the credited release id and the win's crown level, or undefined when the
 *          artist did not win that show on that date
 */
export function getWinningReleaseOnShow(
  dataStore: DataStore,
  artist: ParsedArtist,
  date: string,
  source: string,
): { releaseId: string; crownLevel: number } | undefined {
  const artistId = artist.id;
  const win = dataStore.chartWins.get(date)?.get(source);
  if (!win || !win.artistIds.includes(artistId)) return undefined;
  const crownLevel = Math.max(1, win.crownLevels.get(artistId) ?? 1);

  let best: { releaseId: string; value: number } | undefined;
  for (const release of artist.releases) {
    const dv = release.dailyValues.get(date);
    if (!dv || dv.source !== source) continue;
    if (getReleaseWinOnDate(dataStore, artistId, release.id, date, source)) {
      return { releaseId: release.id, crownLevel };
    }
    if (!best || dv.value > best.value) best = { releaseId: release.id, value: dv.value };
  }
  return best ? { releaseId: best.releaseId, crownLevel } : undefined;
}

/**
 * Returns the number of elements in a sorted array that are ≤ target.
 * Uses binary search for O(log n) performance.
 */
function upperBound(sortedDates: string[], target: string): number {
  let lo = 0;
  let hi = sortedDates.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedDates[mid] <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * Compute the cumulative value for a specific release up to the given date.
 */
export function computeReleaseCumulativeValue(
  artist: ParsedArtist,
  releaseId: string,
  date: string,
  dates: string[],
): number {
  const release = artist.releases.find(r => r.id === releaseId);
  if (!release) return 0;
  let cumulative = 0;
  for (const d of dates) {
    if (d > date) break;
    const entry = release.dailyValues.get(d);
    if (entry) cumulative += entry.value;
  }
  return cumulative;
}

/**
 * Identify the featured release for an artist on a given date.
 *
 * - If one or more releases have a non-zero daily value on the current date,
 *   the featured release is the one with the highest value.
 * - If all releases have zero (or no entry) on the current date, retain the
 *   most recent release that had a non-zero value (scanning backwards through dates).
 * - If no release ever had a non-zero value, fall back to the first release.
 */
export function identifyFeaturedRelease(
  artist: ParsedArtist,
  date: string,
  dates: string[],
): FeaturedReleaseInfo {
  // Check current date: find release with highest daily value
  let bestRelease: { id: string; title: string } | null = null;
  let bestValue = 0;

  for (const release of artist.releases) {
    const entry = release.dailyValues.get(date);
    const value = entry?.value ?? 0;
    if (value > bestValue) {
      bestValue = value;
      bestRelease = { id: release.id, title: release.title };
    }
  }

  if (bestRelease) {
    return { releaseId: bestRelease.id, title: bestRelease.title };
  }

  // All zero on current date — find most recent release with non-zero value
  // Walk backwards through dates before the current date
  for (let i = dates.length - 1; i >= 0; i--) {
    const d = dates[i];
    if (d >= date) continue; // only look at dates before current
    for (const release of artist.releases) {
      const entry = release.dailyValues.get(d);
      if (entry && entry.value > 0) {
        return { releaseId: release.id, title: release.title };
      }
    }
  }

  // Fallback: first release
  const fallback = artist.releases[0];
  return { releaseId: fallback?.id ?? "", title: fallback?.title ?? "" };
}


/**
 * Compute a full chart snapshot for a given date.
 *
 * @param date - The current date (YYYY-MM-DD)
 * @param dataStore - The loaded DataStore with all artist data
 * @param previousSnapshot - Optional previous snapshot for stable sort and previous values
 * @param source - Optional source filter; when provided and !== "all", only sums dailyValues matching that source
 * @returns A ChartSnapshot with ranked entries
 */
export function computeSnapshot(
  date: string,
  dataStore: DataStore,
  previousSnapshot?: ChartSnapshot,
  source?: string,
): ChartSnapshot {
  const { artists, dates } = dataStore;

  // Build a lookup from the previous snapshot for previousCumulativeValue,
  // previousRank, and tie-breaking order.
  const previousMap = new Map<string, { cumulativeValue: number; rank: number; index: number }>();
  if (previousSnapshot) {
    for (let i = 0; i < previousSnapshot.entries.length; i++) {
      const e = previousSnapshot.entries[i];
      previousMap.set(e.artistId, {
        cumulativeValue: e.cumulativeValue,
        rank: e.rank,
        index: i,
      });
    }
  }

  // Build unsorted entries for all artists
  const unsorted: RankedEntry[] = [];

  for (const [artistId, artist] of artists) {
    const dailyValue = computeDailyValue(artist, date);
    const cumulativeValue = (source && source !== "all")
      ? computeCumulativeValueFiltered(artist, date, dates, source)
      : computeCumulativeValue(artist, date, dates);
    const prev = previousMap.get(artistId);
    const previousCumulativeValue = prev?.cumulativeValue ?? 0;
    const previousRank = prev?.rank ?? 0;
    const featuredRelease = identifyFeaturedRelease(artist, date, dates);

    unsorted.push({
      artistId,
      artistName: shortenAssociatedActs(artist.name),
      artistType: artist.artistType,
      generation: artist.generation,
      logoUrl: artist.logoUrl,
      cumulativeValue,
      previousCumulativeValue,
      dailyValue,
      rank: 0, // will be assigned after sorting
      previousRank,
      featuredRelease,
      isGoalpost: false,
    });
  }

  // Filter out entries with zero cumulative value — only artists who have
  // earned points should appear in the snapshot. The previousMap still
  // tracks all artists so transitions from 0→non-zero are handled correctly.
  const nonZero = unsorted.filter(e => e.cumulativeValue > 0);

  // Sort descending by cumulative value, with stable sort for ties
  // (preserve previous order from previousSnapshot)
  nonZero.sort((a, b) => {
    if (b.cumulativeValue !== a.cumulativeValue) {
      return b.cumulativeValue - a.cumulativeValue;
    }
    // Tie: preserve previous relative order
    const prevA = previousMap.get(a.artistId);
    const prevB = previousMap.get(b.artistId);
    if (prevA != null && prevB != null) {
      return prevA.index - prevB.index;
    }
    // If one was in previous and the other wasn't, the one that was comes first
    if (prevA != null) return -1;
    if (prevB != null) return 1;
    // Neither in previous — maintain insertion order (stable)
    return 0;
  });

  // Assign ranks (1-based) on filtered array only
  for (let i = 0; i < nonZero.length; i++) {
    nonZero[i].rank = i + 1;
  }

  return {
    date,
    entries: nonZero,
  };
}


/**
 * Compute a chart snapshot for Songs mode — one RankedEntry per release.
 *
 * @param date - The current date (YYYY-MM-DD)
 * @param dataStore - The loaded DataStore with all artist data
 * @param filterState - The current filter state (source filter applied)
 * @param previousSnapshot - Optional previous snapshot for stable sort
 * @returns A ChartSnapshot with one entry per release
 */
export function computeSnapshotSongs(
  date: string,
  dataStore: DataStore,
  filterState: FilterState,
  previousSnapshot?: ChartSnapshot,
): ChartSnapshot {
  const { artists, dates } = dataStore;
  const source = filterState.source;

  // Build a lookup from the previous snapshot for tie-breaking
  const previousMap = new Map<string, { cumulativeValue: number; rank: number; index: number }>();
  if (previousSnapshot) {
    for (let i = 0; i < previousSnapshot.entries.length; i++) {
      const e = previousSnapshot.entries[i];
      const key = e.releaseKey ?? e.artistId;
      previousMap.set(key, {
        cumulativeValue: e.cumulativeValue,
        rank: e.rank,
        index: i,
      });
    }
  }

  const unsorted: RankedEntry[] = [];
  const processedReleases = new Set<string>();

  for (const [artistId, artist] of artists) {
    for (const release of artist.releases) {
      // Only include releases that have ANY dailyValues data at all
      if (release.dailyValues.size === 0) continue;

      // Deduplicate multi-artist releases: only process from the first artist in artistIds
      // If this artist is not the first in the release's artistIds, skip it
      if (release.artistIds.length > 1 && release.artistIds[0] !== artistId) continue;

      // Also skip if we've already seen this exact release (by title + first artistId combo)
      const dedupeKey = `${release.artistIds[0]}::${release.id}`;
      if (processedReleases.has(dedupeKey)) continue;
      processedReleases.add(dedupeKey);

      // Compute cumulative value for this specific release, filtered by source
      let cumulativeValue = 0;
      for (const d of dates) {
        if (d > date) break;
        const entry = release.dailyValues.get(d);
        if (entry) {
          if (source === "all" || entry.source === source) {
            cumulativeValue += entry.value;
          }
        }
      }

      // Compute daily value for this release on the current date
      let dailyValue = 0;
      const todayEntry = release.dailyValues.get(date);
      if (todayEntry) {
        if (source === "all" || todayEntry.source === source) {
          dailyValue = todayEntry.value;
        }
      }

      const releaseKey = `${release.artistIds[0]}::${release.id}`;
      const prev = previousMap.get(releaseKey);
      const previousCumulativeValue = prev?.cumulativeValue ?? 0;
      const previousRank = prev?.rank ?? 0;

      // Resolve co-artists (using the primary artist as parent for fallback)
      const primaryArtist = dataStore.artists.get(release.artistIds[0]) ?? artist;
      const coArtists = resolveArtists(release.artistIds, dataStore, primaryArtist);

      unsorted.push({
        artistId: releaseKey,
        artistName: release.title,
        artistType: artist.artistType,
        generation: artist.generation,
        logoUrl: coArtists.length > 0 ? coArtists[0].logoUrl : artist.logoUrl,
        cumulativeValue,
        previousCumulativeValue,
        dailyValue,
        rank: 0,
        previousRank,
        featuredRelease: { releaseId: release.id, title: coArtists.map(a => {
          return `${shortenAssociatedActs(a.name)} ${toRomanNumeral(a.generation)}`;
        }).join(' • ') },
        isGoalpost: false,
        releaseKey,
        coArtists,
        mode: "songs",
      });
    }
  }

  // Sort descending by cumulativeValue with stable sort for ties
  unsorted.sort((a, b) => {
    if (b.cumulativeValue !== a.cumulativeValue) {
      return b.cumulativeValue - a.cumulativeValue;
    }
    // Tie: preserve previous relative order
    const keyA = a.releaseKey!;
    const keyB = b.releaseKey!;
    const prevA = previousMap.get(keyA);
    const prevB = previousMap.get(keyB);
    if (prevA != null && prevB != null) {
      return prevA.index - prevB.index;
    }
    if (prevA != null) return -1;
    if (prevB != null) return 1;
    return 0;
  });

  // Filter out entries with zero cumulative value (same as artist mode)
  const nonZero = unsorted.filter(e => e.cumulativeValue > 0);

  // Assign contiguous 1-based ranks
  for (let i = 0; i < nonZero.length; i++) {
    nonZero[i].rank = i + 1;
  }

  return {
    date,
    entries: nonZero,
  };
}


/**
 * Apply generation filtering to ranked entries.
 *
 * When generation is "all", returns entries unchanged.
 * When a specific generation number is provided, keeps only entries where:
 * - The entry's own generation matches, OR
 * - At least one co-artist's generation matches (Songs mode)
 *
 * After filtering, re-assigns contiguous 1-based ranks sorted by descending cumulativeValue.
 */
export function applyGenerationFilter(
  entries: RankedEntry[],
  generation: number | "all",
): RankedEntry[] {
  if (generation === "all") {
    // Re-assign contiguous ranks even for "all"
    return entries.map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
  }

  // Filter entries matching the selected generation
  const filtered = entries.filter((entry) => {
    // Songs mode: check co-artists array
    if (entry.coArtists && entry.coArtists.length > 0) {
      return entry.coArtists.some((a) => a.generation === generation);
    }
    // Artists mode: check the entry's own generation field
    return entry.generation === generation;
  });

  // Re-assign contiguous 1-based ranks
  return filtered.map((entry, index) => ({
    ...entry,
    rank: index + 1,
  }));
}

/**
 * Extract all unique generation numbers from a DataStore's artists.
 * Returns them sorted in descending numeric order.
 */
export function extractGenerations(dataStore: DataStore): number[] {
  const generations = new Set<number>();
  for (const [, artist] of dataStore.artists) {
    generations.add(artist.generation);
  }
  return Array.from(generations).sort((a, b) => b - a);
}

/**
 * Deduplicate entries by artist, keeping only the highest-value release per artist.
 * If an artist has multiple releases tied at the same highest value, the first
 * encountered in iteration order is kept.
 */
function deduplicateByArtist(
  entries: { artistId: string; releaseId: string; value: number }[],
): { artistId: string; releaseId: string; value: number }[] {
  const bestByArtist = new Map<string, { artistId: string; releaseId: string; value: number }>();
  for (const entry of entries) {
    const existing = bestByArtist.get(entry.artistId);
    if (!existing || entry.value > existing.value) {
      bestByArtist.set(entry.artistId, entry);
    }
  }
  return Array.from(bestByArtist.values());
}

/**
 * Compute chart wins across all dates and sources.
 *
 * For each (date, source) pair, the artist(s) with the highest DailyValueEntry
 * value are the winners. Ties result in all tied artists being winners.
 *
 * Before determining winners, entries are deduplicated per artist so that each
 * artist is represented by at most one release (the highest-value one). Crown
 * level increments apply only to the selected release.
 *
 * Crown levels track the total number of wins per (artistId, releaseId, source)
 * tuple with no upper bound. The crown level for a given date entry is the running
 * total up to and including that date.
 *
 * @returns An object containing:
 *   - chartWins: Map<date, Map<source, { artistIds, crownLevels }>>
 *     where crownLevels is Map<artistId, crownLevel>
 *   - releaseWinDates: Map<releaseKey, string[]>
 *     where releaseKey is `${artistId}::${releaseId}` and the array contains
 *     chronologically sorted dates on which that release won
 */
export function computeChartWins(
  dataStore: DataStore,
): {
  chartWins: Map<string, Map<string, { artistIds: string[]; crownLevels: Map<string, number> }>>;
  releaseWinDates: Map<string, string[]>;
} {
  const { artists, dates } = dataStore;

  // Running win counts per (artistId, releaseId, source) → total wins
  // Key format: `${artistId}|${releaseId}|${source}`
  const winCounts = new Map<string, number>();

  // Maps releaseKey (artistId::releaseId) → array of win dates
  const releaseWinDates = new Map<string, string[]>();

  const result = new Map<
    string,
    Map<string, { artistIds: string[]; crownLevels: Map<string, number> }>
  >();

  for (const date of dates) {
    // Collect all (artistId, releaseId, source, value) entries for this date
    const entriesBySource = new Map<
      string,
      { artistId: string; releaseId: string; value: number }[]
    >();

    for (const [artistId, artist] of artists) {
      for (const release of artist.releases) {
        const dv: DailyValueEntry | undefined = release.dailyValues.get(date);
        if (!dv) continue;

        const source = dv.source;
        if (!entriesBySource.has(source)) {
          entriesBySource.set(source, []);
        }
        entriesBySource.get(source)!.push({
          artistId,
          releaseId: release.id,
          value: dv.value,
        });
      }
    }

    // For each source, determine winner(s) and update crown levels
    const sourceMap = new Map<
      string,
      { artistIds: string[]; crownLevels: Map<string, number> }
    >();

    for (const [source, rawEntries] of entriesBySource) {
      // Deduplicate: keep only the highest-value release per artist
      const entries = deduplicateByArtist(rawEntries);

      // Find the maximum value for this (date, source)
      let maxValue = -Infinity;
      for (const entry of entries) {
        if (entry.value > maxValue) {
          maxValue = entry.value;
        }
      }

      // Collect all artists tied at the max value
      const winners = entries.filter((e) => e.value === maxValue);

      // Update running win counts for each winner's (artistId, releaseId, source) tuple
      for (const winner of winners) {
        const key = `${winner.artistId}|${winner.releaseId}|${source}`;
        const prev = winCounts.get(key) ?? 0;
        winCounts.set(key, prev + 1);

        // Track release win dates
        const releaseKey = `${winner.artistId}::${winner.releaseId}`;
        if (!releaseWinDates.has(releaseKey)) {
          releaseWinDates.set(releaseKey, []);
        }
        releaseWinDates.get(releaseKey)!.push(date);
      }

      // Build crown levels for this (date, source) — one entry per winning artistId
      const crownLevels = new Map<string, number>();
      const winnerArtistIds = new Set<string>();

      for (const winner of winners) {
        winnerArtistIds.add(winner.artistId);
        const key = `${winner.artistId}|${winner.releaseId}|${source}`;
        const totalWins = winCounts.get(key) ?? 0;
        const crownLevel = totalWins;
        const existing = crownLevels.get(winner.artistId) ?? 0;
        if (crownLevel > existing) {
          crownLevels.set(winner.artistId, crownLevel);
        }
      }

      sourceMap.set(source, {
        artistIds: Array.from(winnerArtistIds),
        crownLevels,
      });
    }

    if (sourceMap.size > 0) {
      result.set(date, sourceMap);
    }
  }

  // Sort each release's date array chronologically
  // (dates are already processed in order, so arrays should already be sorted,
  // but we sort explicitly to guarantee correctness)
  for (const [, winDates] of releaseWinDates) {
    winDates.sort();
  }

  return { chartWins: result, releaseWinDates };
}
