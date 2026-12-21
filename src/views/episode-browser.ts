/**
 * Episode Browser — scrollable card-based view of chart show episodes.
 * Extracts episodes from DataStore dailyValues, groups by (source, episode, date),
 * and renders cards with chart entries, winners, and expandable performances.
 */

import type { DataStore, ParsedArtist, ParsedRelease } from "../models.ts";
import { competitionRanks, formatWinCount, shortenAssociatedActs } from "../utils.ts";
import { isNewTabIntent } from "../url-state.ts";

/**
 * Format an array of names with Oxford comma.
 * 1 name: "A"
 * 2 names: "A and B"
 * 3+ names: "A, B, and C"
 */
function formatOxfordComma(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/** Source key → logo path mapping */
const SOURCE_LOGOS: Record<string, string> = {
  inkigayo: "assets/sources/inkigayo.png",
  the_show: "assets/sources/the_show.png",
  show_champion: "assets/sources/show_champion.png",
  music_bank: "assets/sources/music_bank.png",
  m_countdown: "assets/sources/m_countdown.png",
  show_music_core: "assets/sources/show_music_core.png",
  show_kpop: "assets/sources/show_kpop.png",
};

/** Source key → human-readable label */
const SOURCE_LABELS: Record<string, string> = {
  inkigayo: "SBS Inkigayo",
  the_show: "SBS The Show",
  show_champion: "MBC M Show Champion",
  music_bank: "KBS Music Bank",
  m_countdown: "Mnet M Countdown",
  show_music_core: "MBC Show! Music Core",
  show_kpop: "Arirang TV Show K-Pop",
};

/** A single chart entry within an episode */
interface EpisodeChartEntry {
  /** Primary artist ID (first in artistIds) — used for lookups */
  artistId: string;
  artistName: string;
  releaseTitle: string;
  value: number;
  /** True when `value` was estimated by the score-fill curve (not published). */
  estimated: boolean;
  /**
   * Standard competition rank (1-based), preserved when filtering. Ties
   * (equal value) share the same rank, and the next distinct value takes the
   * rank of its position (skipping the tied slots). E.g. 1/2/2/4/5.
   */
  originalRank: number;
  /**
   * Earliest date this release ever appeared on any chart (YYYY-MM-DD).
   * Used as the tie-break so newer songs sort above older ones.
   */
  releaseEarliestDate: string;
  /** All artist IDs credited on this release */
  artistIds: string[];
}

/** A live performance embed for an episode */
interface EpisodePerformance {
  artistName: string;
  releaseTitle: string;
  url: string;
}

/** A fully resolved episode */
interface Episode {
  source: string;
  episode: number;
  date: string;
  entries: EpisodeChartEntry[];
  performances: EpisodePerformance[];
}

export class EpisodeBrowser {
  private container: HTMLElement | null = null;
  private dataStore: DataStore | null = null;
  private episodes: Episode[] = [];
  private filteredEpisodes: Episode[] = [];
  private sourceFilter = "all";
  private generationFilter: number | "all" = "all";
  private artistFilter = "all";
  private episodeSort: "desc" | "asc" = "desc";
  private displayedCount = 0;
  private scrollContainer: HTMLElement | null = null;
  private scrollHandler: (() => void) | null = null;
  private readonly PAGE_SIZE = 20;

  /** Callback when an artist name is clicked (plain left-click, in-place nav) */
  onArtistClick: ((artistId: string) => void) | null = null;

  /**
   * Resolver for the shareable URL an artist link points to. When provided,
   * the link becomes a real navigable href so modifier/middle clicks open it
   * in a new tab natively. Falls back to "#" when not set.
   */
  artistUrl: ((artistId: string) => string) | null = null;

  mount(container: HTMLElement, dataStore: DataStore): void {
    this.container = container;
    this.dataStore = dataStore;
    this.extractEpisodes();
    this.applyFilter();
    this.render();
  }

  setSourceFilter(source: string): void {
    if (this.sourceFilter === source) return;
    this.sourceFilter = source;
    this.applyFilter();
    this.render();
  }

  setGenerationFilter(generation: number | "all"): void {
    if (this.generationFilter === generation) return;
    this.generationFilter = generation;
    this.applyFilter();
    this.render();
  }

  setArtistFilter(artist: string): void {
    if (this.artistFilter === artist) return;
    this.artistFilter = artist;
    this.applyFilter();
    this.render();
  }

  /**
   * Set the episode date sort direction ("desc" = most recent first, the
   * default; "asc" = oldest first). Re-sorts the extracted episodes and
   * re-renders. No-op if unchanged.
   */
  setEpisodeSort(order: "desc" | "asc"): void {
    if (this.episodeSort === order) return;
    this.episodeSort = order;
    this.sortEpisodes();
    this.applyFilter();
    this.render();
  }

  unmount(): void {
    if (this.container && this.scrollHandler) {
      this.container.removeEventListener("scroll", this.scrollHandler);
    }
    this.scrollHandler = null;
    if (this.container) {
      this.container.innerHTML = "";
    }
    this.scrollContainer = null;
    this.container = null;
  }

  // ─── Private ─────────────────────────────────────────────────────────

  private extractEpisodes(): void {
    if (!this.dataStore) return;

    // Group entries by (source, episode, date) key
    const episodeMap = new Map<
      string,
      { source: string; episode: number; date: string; entries: EpisodeChartEntry[]; performances: EpisodePerformance[] }
    >();

    for (const [artistId, artist] of this.dataStore.artists) {
      for (const release of artist.releases) {
        this.extractFromRelease(artistId, artist, release, episodeMap);
      }
    }

    // Convert map to array, resolve winners, sort by date desc
    this.episodes = [];
    for (const ep of episodeMap.values()) {
      // Sort by value desc; break ties by recency (newer release first),
      // i.e. later earliest-chart-date on top.
      ep.entries.sort((a, b) =>
        b.value - a.value || b.releaseEarliestDate.localeCompare(a.releaseEarliestDate),
      );

      // Assign standard competition ranks (1-based): equal values share a
      // rank, and the next distinct value takes the rank of its position
      // (skipping the tied slots). E.g. 1/2/2/4/5.
      const ranks = competitionRanks(ep.entries, e => e.value);
      for (let i = 0; i < ep.entries.length; i++) {
        ep.entries[i].originalRank = ranks[i];
      }

      // Crowns are resolved per-entry at render time (see getEntryCrownLevel),
      // so tied-for-first entries each show their own crown.

      this.episodes.push({
        source: ep.source,
        episode: ep.episode,
        date: ep.date,
        entries: ep.entries,
        performances: ep.performances,
      });
    }

    // Order episodes by date per the current sort direction (default: most
    // recent first).
    this.sortEpisodes();
  }

  /**
   * Sort the extracted episodes by date according to `episodeSort`:
   * "desc" (default) puts the most recent first, "asc" the oldest first.
   */
  private sortEpisodes(): void {
    this.episodes.sort((a, b) =>
      this.episodeSort === "asc"
        ? a.date.localeCompare(b.date)
        : b.date.localeCompare(a.date),
    );
  }

  /**
   * Returns the crown level for a chart entry if its artist recorded a win on
   * this episode's (date, source), otherwise null. Used to render a crown on
   * every entry tied for first (a genuine tie yields multiple crowns).
   */
  private getEntryCrownLevel(episode: Episode, entry: EpisodeChartEntry): number | null {
    const dateWins = this.dataStore?.chartWins.get(episode.date);
    const sourceWins = dateWins?.get(episode.source);
    if (!sourceWins) return null;
    for (const artistId of entry.artistIds) {
      if (sourceWins.artistIds.includes(artistId)) {
        return sourceWins.crownLevels.get(artistId) ?? 1;
      }
    }
    return null;
  }

  private extractFromRelease(
    artistId: string,
    _artist: ParsedArtist,
    release: ParsedRelease,
    episodeMap: Map<string, { source: string; episode: number; date: string; entries: EpisodeChartEntry[]; performances: EpisodePerformance[] }>,
  ): void {
    // Deduplicate multi-artist releases: only process from the first artist in artistIds
    if (release.artistIds.length > 1 && release.artistIds[0] !== artistId) return;

    // Resolve display name for the combined artists (Oxford comma)
    const artistNames = release.artistIds.map(id => {
      const a = this.dataStore?.artists.get(id);
      return a ? shortenAssociatedActs(a.name) : id;
    });
    const displayName = formatOxfordComma(artistNames);

    // Earliest date this release ever charted (across all sources/episodes) —
    // used as the recency tie-break: newer releases sort above older ones.
    let releaseEarliestDate = "";
    for (const date of release.dailyValues.keys()) {
      if (releaseEarliestDate === "" || date < releaseEarliestDate) {
        releaseEarliestDate = date;
      }
    }

    for (const [date, dv] of release.dailyValues) {
      const key = `${dv.source}::${dv.episode}::${date}`;
      if (!episodeMap.has(key)) {
        episodeMap.set(key, {
          source: dv.source,
          episode: dv.episode,
          date,
          entries: [],
          performances: [],
        });
      }
      const ep = episodeMap.get(key)!;
      ep.entries.push({
        artistId,
        artistName: displayName,
        releaseTitle: release.title,
        value: dv.value,
        estimated: dv.estimated === true,
        originalRank: 0, // Assigned after sorting in extractEpisodes
        releaseEarliestDate,
        artistIds: [...release.artistIds],
      });
    }

    // Extract live performances for this release
    for (const [date, embeds] of release.embeds) {
      const livePerformances = embeds.filter(e => e.type === "live_performance");
      if (livePerformances.length === 0) continue;

      // Check if this date has a dailyValue (i.e., belongs to an episode)
      const dv = release.dailyValues.get(date);
      if (!dv) continue;

      const key = `${dv.source}::${dv.episode}::${date}`;
      const ep = episodeMap.get(key);
      if (!ep) continue;

      for (const perf of livePerformances) {
        ep.performances.push({
          artistName: displayName,
          releaseTitle: release.title,
          url: perf.url,
        });
      }
    }
  }

  private applyFilter(): void {
    let episodes = this.episodes;

    // Filter by source
    if (this.sourceFilter !== "all") {
      episodes = episodes.filter(ep => ep.source === this.sourceFilter);
    }

    // Filter entries within each episode by generation/artist (preserving original rank)
    if (this.generationFilter !== "all" || this.artistFilter !== "all") {
      episodes = episodes.map(ep => {
        const filtered = ep.entries.filter(entry => {
          // For generation filter, check the primary artist
          if (this.generationFilter !== "all") {
            const artist = this.dataStore?.artists.get(entry.artistId);
            if (!artist || artist.generation !== this.generationFilter) {
              // Also check co-artists for generation match
              const anyMatch = entry.artistIds.some(id => {
                const a = this.dataStore?.artists.get(id);
                return a && a.generation === this.generationFilter;
              });
              if (!anyMatch) return false;
            }
          }
          // For artist filter, match if the filtered artist is ANY of the credited artists
          if (this.artistFilter !== "all" && !entry.artistIds.includes(this.artistFilter)) return false;
          return true;
        });
        return { ...ep, entries: filtered };
      }).filter(ep => ep.entries.length > 0);
    }

    this.filteredEpisodes = episodes;
    this.displayedCount = 0;
  }

  private render(): void {
    if (!this.container) return;

    // Remove previous scroll listener if re-rendering
    if (this.scrollHandler) {
      this.container.removeEventListener("scroll", this.scrollHandler);
      this.scrollHandler = null;
    }

    this.container.innerHTML = "";

    this.scrollContainer = document.createElement("div");
    this.scrollContainer.className = "episode-browser";

    this.displayedCount = 0;
    this.loadMore();

    // Scroll listener on the actual scrolling container (the parent with overflow-y: auto)
    this.scrollHandler = () => this.handleScroll();
    this.container.addEventListener("scroll", this.scrollHandler);

    this.container.appendChild(this.scrollContainer);
  }

  private loadMore(): void {
    if (!this.scrollContainer) return;
    const start = this.displayedCount;
    const end = Math.min(start + this.PAGE_SIZE, this.filteredEpisodes.length);

    for (let i = start; i < end; i++) {
      const card = this.createCard(this.filteredEpisodes[i]);
      this.scrollContainer.appendChild(card);
    }

    this.displayedCount = end;
  }

  private handleScroll(): void {
    if (!this.container) return;
    const { scrollTop, scrollHeight, clientHeight } = this.container;
    // Load more when within 200px of bottom
    if (scrollTop + clientHeight >= scrollHeight - 200) {
      if (this.displayedCount < this.filteredEpisodes.length) {
        this.loadMore();
      }
    }
  }

  private createCard(episode: Episode): HTMLElement {
    const card = document.createElement("div");
    card.className = "episode-card";

    // Header
    const header = document.createElement("div");
    header.className = "episode-card__header";

    const logo = document.createElement("img");
    logo.className = "episode-card__show-logo";
    logo.src = SOURCE_LOGOS[episode.source] ?? "";
    logo.alt = SOURCE_LABELS[episode.source] ?? episode.source;
    logo.width = 28;
    logo.height = 28;
    header.appendChild(logo);

    const showName = document.createElement("span");
    showName.className = "episode-card__show-name";
    showName.textContent = SOURCE_LABELS[episode.source] ?? episode.source;
    header.appendChild(showName);

    const episodeNum = document.createElement("span");
    episodeNum.className = "episode-card__episode-num";
    episodeNum.textContent = `Episode #${episode.episode}`;
    header.appendChild(episodeNum);

    const dateEl = document.createElement("span");
    dateEl.className = "episode-card__date";
    dateEl.textContent = episode.date;
    header.appendChild(dateEl);

    card.appendChild(header);

    // Chart entries — show top 3 by default, expandable to full list
    const chart = document.createElement("div");
    chart.className = "episode-card__chart";

    // Build a map of performances by artistId+releaseTitle for inline embeds
    const perfMap = new Map<string, string>(); // key → url
    for (const perf of episode.performances) {
      perfMap.set(`${perf.artistName}::${perf.releaseTitle}`, perf.url);
    }

    for (let i = 0; i < episode.entries.length; i++) {
      const entry = episode.entries[i];
      const row = document.createElement("div");
      row.className = "episode-card__chart-entry";
      if (i >= 3) row.classList.add("episode-card__chart-entry--hidden");

      // Rank: every rank-1 entry that recorded a win gets a crown SVG (so
      // 2+ releases tied for first each show a crown). Others get a rank number.
      const entryCrownLevel = entry.originalRank === 1
        ? this.getEntryCrownLevel(episode, entry)
        : null;
      if (entryCrownLevel !== null) {
        const crownLevel = Math.min(entryCrownLevel, 12);
        // Crown height scales with level: levels 1-6 → 24px, 7-9 → 36px, 10+ → 48px
        const crownHeight = crownLevel >= 10 ? 48 : crownLevel >= 7 ? 36 : 24;
        const crownContainer = document.createElement("span");
        crownContainer.className = "episode-card__rank episode-card__rank--crown";
        crownContainer.style.height = `${crownHeight}px`;
        const crownImg = document.createElement("img");
        crownImg.className = "episode-card__crown";
        crownImg.src = `assets/crowns/crown-${crownLevel}.svg`;
        crownImg.alt = formatWinCount(entryCrownLevel);
        crownImg.style.height = `${crownHeight}px`;
        crownImg.style.width = "auto";
        crownContainer.appendChild(crownImg);
        row.appendChild(crownContainer);
      } else {
        const rank = document.createElement("span");
        rank.className = "episode-card__rank";
        rank.textContent = `#${entry.originalRank}`;
        row.appendChild(rank);
      }

      const info = document.createElement("span");
      info.className = "episode-card__entry-info";

      // Render each credited artist as a separate clickable link with Oxford comma
      for (let a = 0; a < entry.artistIds.length; a++) {
        const aId = entry.artistIds[a];
        const fullName = this.dataStore?.artists.get(aId)?.name ?? aId;
        const aName = shortenAssociatedActs(fullName);

        const artistLink = document.createElement("a");
        artistLink.className = "episode-card__artist-link";
        artistLink.textContent = aName;
        artistLink.title = fullName;
        artistLink.href = this.artistUrl ? this.artistUrl(aId) : "#";
        artistLink.addEventListener("click", (e) => {
          // Let the browser handle modifier/middle clicks natively (open in a
          // new tab/window) via the real href. Only intercept a plain click.
          if (isNewTabIntent(e)) return;
          e.preventDefault();
          if (this.onArtistClick) {
            this.onArtistClick(aId);
          }
        });
        info.appendChild(artistLink);

        // Add Oxford comma separator between artists
        if (entry.artistIds.length === 2 && a === 0) {
          info.appendChild(document.createTextNode(" and "));
        } else if (entry.artistIds.length > 2 && a < entry.artistIds.length - 2) {
          info.appendChild(document.createTextNode(", "));
        } else if (entry.artistIds.length > 2 && a === entry.artistIds.length - 2) {
          info.appendChild(document.createTextNode(", and "));
        }
      }

      const separator = document.createTextNode(" \u2014 " + entry.releaseTitle);
      info.appendChild(separator);

      row.appendChild(info);

      const points = document.createElement("span");
      points.className = "episode-card__entry-points";
      points.textContent = entry.value.toLocaleString();
      // Flag estimated scores (Music Bank ranks 21+, M Countdown ranks 2+ don't
      // publish real scores; these are filled by a fitted curve). Italic +
      // muted, with a tooltip explaining why.
      if (entry.estimated) {
        points.classList.add("episode-card__entry-points--estimated");
        // Custom CSS tooltip (data-tooltip) rather than the native `title`
        // attribute, which has a slow, non-configurable show delay.
        points.setAttribute("data-tooltip", "Estimated — this show doesn't publish a score for this rank");
      }
      row.appendChild(points);

      chart.appendChild(row);

      // Inline live performance embed below this entry (if exists)
      const perfKey = `${entry.artistName}::${entry.releaseTitle}`;
      const perfUrl = perfMap.get(perfKey);
      if (perfUrl) {
        const embedContainer = document.createElement("div");
        embedContainer.className = "episode-card__embed";
        if (i >= 3) embedContainer.classList.add("episode-card__chart-entry--hidden");

        const iframe = document.createElement("iframe");
        const videoId = this.extractYoutubeId(perfUrl);
        iframe.src = videoId ? `https://www.youtube.com/embed/${videoId}` : perfUrl.replace("watch?v=", "embed/");
        iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
        iframe.allowFullscreen = true;
        iframe.loading = "lazy";
        iframe.title = `${entry.artistName} - ${entry.releaseTitle}`;
        embedContainer.appendChild(iframe);

        chart.appendChild(embedContainer);
      }
    }

    // "Show all" toggle if more than 3 entries
    if (episode.entries.length > 3) {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "episode-card__expand-toggle";
      toggle.textContent = `Show all (${episode.entries.length})`;
      toggle.addEventListener("click", () => {
        const hidden = chart.querySelectorAll(".episode-card__chart-entry--hidden");
        hidden.forEach(el => el.classList.remove("episode-card__chart-entry--hidden"));
        toggle.style.display = "none";
      });
      chart.appendChild(toggle);
    }

    card.appendChild(chart);

    return card;
  }

  private extractYoutubeId(url: string): string | null {
    const patterns = [
      /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
      /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    ];
    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) return match[1];
    }
    return null;
  }
}
