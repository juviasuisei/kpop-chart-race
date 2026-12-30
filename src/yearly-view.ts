/**
 * Yearly View — shows a grid of per-year top-10 bar charts.
 * Each cell displays the top 10 artists by total points earned that year,
 * along with their win count. No animation, no playback — just static bars.
 * All years share the same scale (global max) for at-a-glance comparison.
 */

import type { DataStore, ResolvedArtist } from "./models.ts";
import { ARTIST_TYPE_COLORS } from "./colors.ts";
import { resolveArtists } from "./co-artist-resolver.ts";
import { generateFallbackLogoDataUri, competitionRanks, formatWinCount, shortenAssociatedActs } from "./utils.ts";
import { isNewTabIntent } from "./url-state.ts";
import artistPhotoFiles from "virtual:artist-photo-files";
import { createArtistPhotoIndex, photoKeyFor, type ArtistPhotoIndex } from "./artist-photos.ts";
import { planCellLayout, type BarMetrics, type BarPlan } from "./yearly-bar-layout.ts";
import { barScaleMaxes } from "./yearly-scale.ts";

interface YearlyArtistEntry {
  artistId: string;
  name: string;
  logoUrl: string;
  artistType: string;
  points: number;
  wins: number;
  appearances: number;
}

/** Entry for Songs mode: one per release */
interface YearlySongEntry {
  releaseKey: string;
  title: string;
  logoUrl: string;
  logoUrls: string[];
  artistNames: string[];
  artistType: string;
  points: number;
  wins: number;
  appearances: number;
  coArtists: ResolvedArtist[];
}

export type YearlyMetric = "points" | "wins" | "appearances";

/** A row in a grid year cell: an entry with its true rank and pin flag. */
interface GridRow {
  entry: YearlyArtistEntry;
  /** 1-based rank within the full year ranking. */
  rank: number;
  /** True when this row is the pinned artist appended after the top 10. */
  isPinned: boolean;
}

/** Sentinel year value representing the all-time aggregate across all years */
const ALL_TIME = "all-time" as const;
type YearOrAllTime = number | typeof ALL_TIME;
/** All-Time bars use their own scale; single years share one (see yearly-scale.ts). */
const SEPARATE_SCALE_SETS: ReadonlySet<YearOrAllTime> = new Set<YearOrAllTime>([ALL_TIME]);

export class YearlyView {
  private wrapper: HTMLDivElement | null = null;
  private dataStore: DataStore | null = null;
  private metric: YearlyMetric = "points";
  private sourceFilter: string = "all";
  private zoom: "all" | 10 = 10;
  private displayMode: "songs" | "artists" = "artists";
  private generationFilter: number | "all" = "all";
  private artistFilter: string = "all";
  /** Artist to "pin" in Artists mode: shown at their true rank even when
   *  outside the top 10 (grid zoom only). "all" means no pin. */
  private pinnedArtist: string = "all";

  /** Fired when an artist bar/cell is clicked in Artists mode (plain click). */
  onArtistClick: ((artistId: string) => void) | null = null;

  /**
   * Resolver for the shareable URL an artist bar/cell points to. When set,
   * modifier/middle clicks open that URL in a new tab instead of navigating
   * in place. Falls back to no-op when not provided.
   */
  artistUrl: ((artistId: string) => string) | null = null;

  /** Which artist face photos exist (public/assets/artists), by year. */
  photoIndex: ArtistPhotoIndex = createArtistPhotoIndex(artistPhotoFiles);

  mount(container: HTMLElement, dataStore: DataStore): void {
    this.dataStore = dataStore;
    this.wrapper = document.createElement("div");
    this.wrapper.className = "yearly-view";
    this.render();
    container.appendChild(this.wrapper);
  }

  unmount(): void {
    if (this.wrapper && this.wrapper.parentElement) {
      this.wrapper.parentElement.removeChild(this.wrapper);
    }
    this.wrapper = null;
  }

  setMetric(metric: YearlyMetric): void {
    if (metric === this.metric) return;
    this.metric = metric;
    this.render();
  }

  getMetric(): YearlyMetric {
    return this.metric;
  }

  setSourceFilter(source: string): void {
    if (source === this.sourceFilter) return;
    this.sourceFilter = source;
    this.render();
  }

  getSourceFilter(): string {
    return this.sourceFilter;
  }

  setZoom(zoom: "all" | 10): void {
    const newZoom = zoom === "all" ? "all" : 10;
    if (newZoom === this.zoom) return;
    this.zoom = newZoom;
    this.render();
  }

  getZoom(): "all" | 10 {
    return this.zoom;
  }

  setDisplayMode(mode: "songs" | "artists"): void {
    if (mode === this.displayMode) return;
    this.displayMode = mode;
    this.render();
  }

  getDisplayMode(): "songs" | "artists" {
    return this.displayMode;
  }

  setGenerationFilter(generation: number | "all"): void {
    if (generation === this.generationFilter) return;
    this.generationFilter = generation;
    this.render();
  }

  getGenerationFilter(): number | "all" {
    return this.generationFilter;
  }

  setArtistFilter(artist: string): void {
    if (artist === this.artistFilter) return;
    this.artistFilter = artist;
    this.render();
  }

  getArtistFilter(): string {
    return this.artistFilter;
  }

  setPinnedArtist(artist: string): void {
    if (artist === this.pinnedArtist) return;
    this.pinnedArtist = artist;
    this.render();
  }

  getPinnedArtist(): string {
    return this.pinnedArtist;
  }

  private render(): void {
    if (!this.wrapper || !this.dataStore) return;
    this.wrapper.innerHTML = "";

    const years = this.getYears();
    // Prepend an all-time aggregate across all years, but only when there is
    // more than one year of data (otherwise all-time == the single year).
    const columns: YearOrAllTime[] = years.length > 1 ? [ALL_TIME, ...years] : years;

    if (this.zoom === "all") {
      this.wrapper.className = "yearly-view yearly-view--treemap";
      if (this.displayMode === "songs") {
        this.renderStackedSongs(columns);
      } else {
        this.renderStacked(columns);
      }
    } else {
      this.wrapper.className = "yearly-view";
      if (this.displayMode === "songs") {
        this.renderGridSongs(columns);
      } else {
        this.renderGrid(columns);
      }
    }
  }

  /** Human-readable heading for a year column (all-time gets a special label) */
  private columnLabel(year: YearOrAllTime): string {
    return year === ALL_TIME ? "All-Time" : String(year);
  }

  private renderGrid(years: YearOrAllTime[]): void {
    if (!this.wrapper || !this.dataStore) return;
    const yearRows = new Map<YearOrAllTime, GridRow[]>();

    // The pin only applies in Artists mode at the top-10 (grid) zoom.
    const pinId = this.displayMode === "artists" ? this.pinnedArtist : "all";

    for (const year of years) {
      // Full ranking for the year (Infinity limit), so we know a pinned
      // artist's true rank even when they sit outside the top 10.
      const ranked = this.computeYearData(year, Infinity);
      // Standard competition ranks on the current metric over the full ranking:
      // tied entries share a rank and the next distinct value skips the tied
      // slots (e.g. 5,5,4 → #2,#2,#4).
      const ranks = competitionRanks(ranked, e => this.metricValueOf(e));
      const rows: GridRow[] = ranked
        .slice(0, 10)
        .map((entry, i) => ({ entry, rank: ranks[i], isPinned: false }));

      // Append the pinned artist at their true rank if they appear this year
      // but fell outside the top 10.
      if (pinId !== "all") {
        const pinIndex = ranked.findIndex(e => e.artistId === pinId);
        if (pinIndex >= 10) {
          rows.push({ entry: ranked[pinIndex], rank: ranks[pinIndex], isPinned: true });
        }
      }

      yearRows.set(year, rows);
    }

    // Full-width value per set: All-Time on its own, years on one shared scale (rows include pins).
    const scaleMax = barScaleMaxes(yearRows, row => this.metricValueOf(row.entry), SEPARATE_SCALE_SETS);

    for (const year of years) {
      const rows = yearRows.get(year) ?? [];
      const cell = this.createYearCell(year, rows, scaleMax.get(year) ?? 0);
      if (year === ALL_TIME) cell.classList.add("yearly-view__cell--all-time");
      this.wrapper.appendChild(cell);
    }
  }

  private renderStacked(years: YearOrAllTime[]): void {
    if (!this.wrapper || !this.dataStore) return;

    for (const year of years) {
      const entries = this.computeYearData(year, Infinity);
      if (entries.length === 0) continue;

      const yearBlock = document.createElement("div");
      yearBlock.className = "yearly-treemap__block";
      if (year === ALL_TIME) yearBlock.classList.add("yearly-treemap__block--all-time");

      const heading = document.createElement("h3");
      heading.className = "yearly-treemap__year";
      heading.textContent = this.columnLabel(year);
      yearBlock.appendChild(heading);

      const mapContainer = document.createElement("div");
      mapContainer.className = "yearly-treemap__map";
      yearBlock.appendChild(mapContainer);

      // Compute treemap layout after DOM insertion so we can measure
      this.wrapper.appendChild(yearBlock);

      // Use requestAnimationFrame to measure after layout
      requestAnimationFrame(() => {
        const width = mapContainer.clientWidth;
        const height = mapContainer.clientHeight;
        if (width === 0 || height === 0) return;

        const values = entries.map(e => this.metricValueOf(e));
        const rects = squarify(values, width, height);
        // Standard competition ranks on the current metric (ties share a rank).
        const ranks = competitionRanks(entries, e => this.metricValueOf(e));

        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const rect = rects[i];
          const value = this.metricValueOf(entry);
          if (value === 0) continue;

          // Rendered as an <a> with a real href so modifier/middle/right-click
          // open the artist's timeline in a new tab natively.
          const artistId = entry.artistId;
          const cell = document.createElement("a");
          cell.className = "yearly-treemap__cell";
          cell.href = this.artistUrl ? this.artistUrl(artistId) : "#";
          cell.style.left = `${rect.x}px`;
          cell.style.top = `${rect.y}px`;
          cell.style.width = `${rect.w}px`;
          cell.style.height = `${rect.h}px`;
          cell.style.backgroundColor = ARTIST_TYPE_COLORS[entry.artistType as keyof typeof ARTIST_TYPE_COLORS] ?? "#555";

          // Logo
          const logo = document.createElement("img");
          logo.className = "yearly-treemap__logo";
          logo.src = entry.logoUrl;
          logo.alt = shortenAssociatedActs(entry.name);
          logo.onerror = () => {
            const artist = this.dataStore?.artists.get(entry.artistId);
            logo.src = generateFallbackLogoDataUri(artist?.koreanName ?? entry.name);
          };
          cell.appendChild(logo);

          // Tooltip on hover
          const rank = ranks[i];
          const tooltipText = this.metric === "wins"
            ? `#${rank} · ${shortenAssociatedActs(entry.name)} · ${formatWinCount(entry.wins)}`
            : this.metric === "appearances"
            ? `#${rank} · ${shortenAssociatedActs(entry.name)} · ${entry.appearances} chart ${entry.appearances === 1 ? "entry" : "entries"}`
            : `#${rank} · ${shortenAssociatedActs(entry.name)} · ${entry.points.toLocaleString()} pts`;

          // A plain click navigates in place; modifier/middle clicks fall
          // through to the browser via the real href.
          cell.style.cursor = "pointer";
          cell.addEventListener("click", (e) => {
            if (isNewTabIntent(e)) return;
            e.preventDefault();
            this.onArtistClick?.(artistId);
          });

          cell.addEventListener("mouseenter", () => {
            let tooltip = document.querySelector(".yearly-treemap__tooltip") as HTMLElement | null;
            if (!tooltip) {
              tooltip = document.createElement("div");
              tooltip.className = "yearly-treemap__tooltip";
              document.body.appendChild(tooltip);
            }
            tooltip.textContent = tooltipText;
            tooltip.style.display = "block";
            const cellRect = cell.getBoundingClientRect();
            let left = cellRect.left + cellRect.width / 2;
            const top = cellRect.top - 6;
            tooltip.style.left = `${left}px`;
            tooltip.style.top = `${top}px`;
            // Clamp to viewport
            const tipRect = tooltip.getBoundingClientRect();
            if (tipRect.right > window.innerWidth - 8) {
              tooltip.style.left = `${window.innerWidth - 8 - tipRect.width / 2}px`;
            }
            if (tipRect.left < 8) {
              tooltip.style.left = `${8 + tipRect.width / 2}px`;
            }
          });
          cell.addEventListener("mouseleave", () => {
            const tooltip = document.querySelector(".yearly-treemap__tooltip") as HTMLElement | null;
            if (tooltip) tooltip.style.display = "none";
          });

          mapContainer.appendChild(cell);
        }
      });
    }
  }

  /** Songs mode: grid with release-level entries ("Top 10" zoom) */
  private renderGridSongs(years: YearOrAllTime[]): void {
    if (!this.wrapper || !this.dataStore) return;
    const yearData = new Map<YearOrAllTime, YearlySongEntry[]>();

    for (const year of years) {
      const entries = this.computeYearDataSongs(year, year === ALL_TIME ? Infinity : 10);
      yearData.set(year, entries.slice(0, 10));
    }

    // Full-width value per set: All-Time on its own, years on one shared scale.
    const scaleMax = barScaleMaxes(yearData, e => this.metricValueOf(e), SEPARATE_SCALE_SETS);

    for (const year of years) {
      const entries = yearData.get(year) ?? [];
      const cell = this.createYearCellSongs(year, entries, scaleMax.get(year) ?? 0);
      if (year === ALL_TIME) cell.classList.add("yearly-view__cell--all-time");
      this.wrapper.appendChild(cell);
    }
  }

  /** Songs mode: treemap with per-release cells ("All" zoom) */
  private renderStackedSongs(years: YearOrAllTime[]): void {
    if (!this.wrapper || !this.dataStore) return;

    for (const year of years) {
      const entries = this.computeYearDataSongs(year, Infinity);
      if (entries.length === 0) continue;

      const yearBlock = document.createElement("div");
      yearBlock.className = "yearly-treemap__block";
      if (year === ALL_TIME) yearBlock.classList.add("yearly-treemap__block--all-time");

      const heading = document.createElement("h3");
      heading.className = "yearly-treemap__year";
      heading.textContent = this.columnLabel(year);
      yearBlock.appendChild(heading);

      const mapContainer = document.createElement("div");
      mapContainer.className = "yearly-treemap__map";
      yearBlock.appendChild(mapContainer);

      this.wrapper.appendChild(yearBlock);

      const capturedEntries = entries;
      requestAnimationFrame(() => {
        const width = mapContainer.clientWidth;
        const height = mapContainer.clientHeight;
        if (width === 0 || height === 0) return;

        const values = capturedEntries.map(e => this.metricValueOf(e));
        const rects = squarify(values, width, height);
        // Standard competition ranks on the current metric (ties share a rank).
        const ranks = competitionRanks(capturedEntries, e => this.metricValueOf(e));

        for (let i = 0; i < capturedEntries.length; i++) {
          const entry = capturedEntries[i];
          const rect = rects[i];
          const value = this.metricValueOf(entry);
          if (value === 0) continue;

          const cell = document.createElement("div");
          cell.className = "yearly-treemap__cell";
          cell.style.left = `${rect.x}px`;
          cell.style.top = `${rect.y}px`;
          cell.style.width = `${rect.w}px`;
          cell.style.height = `${rect.h}px`;
          const primaryType = entry.coArtists.length > 0
            ? entry.coArtists[0].artistType
            : entry.artistType;
          cell.style.backgroundColor = ARTIST_TYPE_COLORS[primaryType as keyof typeof ARTIST_TYPE_COLORS] ?? "#555";

          // Render all artist logos (multi-artist: side by side)
          for (let logoIdx = 0; logoIdx < entry.logoUrls.length; logoIdx++) {
            const logoUrl = entry.logoUrls[logoIdx];
            const coArtist = entry.coArtists[logoIdx];
            const logo = document.createElement("img");
            logo.className = "yearly-treemap__logo";
            logo.src = logoUrl;
            logo.alt = entry.title;
            logo.onerror = () => {
              const artistData = coArtist ? this.dataStore?.artists.get(coArtist.id) : undefined;
              const fallbackName = artistData?.koreanName ?? coArtist?.name ?? entry.title;
              logo.src = generateFallbackLogoDataUri(fallbackName);
            };
            cell.appendChild(logo);
          }

          // Tooltip on hover: shows release info
          const rank = ranks[i];
          const artistLabel = entry.coArtists.map(a => shortenAssociatedActs(a.name)).join(" • ");
          const tooltipText = this.metric === "wins"
            ? `#${rank} · ${entry.title} · ${artistLabel} · ${formatWinCount(entry.wins)}`
            : this.metric === "appearances"
            ? `#${rank} · ${entry.title} · ${artistLabel} · ${entry.appearances} chart ${entry.appearances === 1 ? "entry" : "entries"}`
            : `#${rank} · ${entry.title} · ${artistLabel} · ${entry.points.toLocaleString()} pts`;

          cell.addEventListener("mouseenter", () => {
            let tooltip = document.querySelector(".yearly-treemap__tooltip") as HTMLElement | null;
            if (!tooltip) {
              tooltip = document.createElement("div");
              tooltip.className = "yearly-treemap__tooltip";
              document.body.appendChild(tooltip);
            }
            tooltip.textContent = tooltipText;
            tooltip.style.display = "block";
            const cellRect = cell.getBoundingClientRect();
            let left = cellRect.left + cellRect.width / 2;
            const top = cellRect.top - 6;
            tooltip.style.left = `${left}px`;
            tooltip.style.top = `${top}px`;
            const tipRect = tooltip.getBoundingClientRect();
            if (tipRect.right > window.innerWidth - 8) {
              tooltip.style.left = `${window.innerWidth - 8 - tipRect.width / 2}px`;
            }
            if (tipRect.left < 8) {
              tooltip.style.left = `${8 + tipRect.width / 2}px`;
            }
          });
          cell.addEventListener("mouseleave", () => {
            const tooltip = document.querySelector(".yearly-treemap__tooltip") as HTMLElement | null;
            if (tooltip) tooltip.style.display = "none";
          });

          mapContainer.appendChild(cell);
        }
      });
    }
  }

  /** Creates a year cell for Songs mode grid */
  private createYearCellSongs(year: YearOrAllTime, entries: YearlySongEntry[], globalMax: number): HTMLDivElement {
    const cell = document.createElement("div");
    cell.className = "yearly-view__cell";

    const heading = document.createElement("h2");
    heading.className = "yearly-view__year";
    heading.textContent = this.columnLabel(year);
    cell.appendChild(heading);

    if (entries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "yearly-view__empty";
      empty.textContent = "No data";
      cell.appendChild(empty);
      return cell;
    }

    const barsContainer = document.createElement("div");
    barsContainer.className = "yearly-view__bars";
    const requestLayout = this.makeLayoutScheduler(barsContainer);

    // Standard competition ranks on the current metric: tied entries share a
    // rank and the next distinct value skips the tied slots (e.g. 5,5,4 →
    // #2,#2,#4). Entries are already sorted by metric, so ties are adjacent.
    const ranks = competitionRanks(entries, e => this.metricValueOf(e));

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const row = document.createElement("div");
      row.className = "yearly-view__row";

      const rank = document.createElement("span");
      rank.className = "yearly-view__rank";
      const primaryType = entry.coArtists.length > 0
        ? entry.coArtists[0].artistType
        : entry.artistType;
      rank.textContent = `#${ranks[i]}`;
      rank.style.backgroundColor = ARTIST_TYPE_COLORS[primaryType as keyof typeof ARTIST_TYPE_COLORS] ?? "#555";

      const barTrack = document.createElement("div");
      barTrack.className = "yearly-view__bar-track";

      const bar = document.createElement("div");
      bar.className = "yearly-view__bar";
      bar.style.backgroundColor = ARTIST_TYPE_COLORS[primaryType as keyof typeof ARTIST_TYPE_COLORS] ?? "#555";
      const metricValue = this.metricValueOf(entry);
      const widthPct = globalMax > 0 ? (metricValue / globalMax) * 100 : 0;
      bar.style.width = `${widthPct}%`;

      // Logo
      const logo = document.createElement("img");
      logo.className = "yearly-view__logo";
      logo.src = entry.logoUrl;
      logo.alt = "";
      logo.onerror = () => {
        const primaryArtist = entry.coArtists[0];
        const artistData = primaryArtist ? this.dataStore?.artists.get(primaryArtist.id) : undefined;
        const fallbackName = artistData?.koreanName ?? primaryArtist?.name ?? entry.title;
        logo.src = generateFallbackLogoDataUri(fallbackName);
      };
      bar.appendChild(logo);

      // Label format: "Release Title • Artist Name(s)"
      const artistLabel = entry.artistNames.join(" • ");
      const labelText = `${entry.title} • ${artistLabel}`;

      const name = document.createElement("span");
      name.className = "yearly-view__name";
      name.textContent = labelText;
      bar.appendChild(name);

      const songFaces = this.buildFaces(entry.coArtists, year, requestLayout);
      if (songFaces) bar.appendChild(songFaces);

      const statsText = this.formatStatsText(entry);

      const stats = document.createElement("span");
      stats.className = "yearly-view__stats";
      stats.textContent = statsText;
      bar.appendChild(stats);

      barTrack.appendChild(bar);

      row.appendChild(rank);
      row.appendChild(barTrack);
      barsContainer.appendChild(row);
    }

    cell.appendChild(barsContainer);

    requestLayout();

    return cell;
  }

  /**
   * Face photos for a bar: the exact `year` photo of each artist that has
   * one, or the latest available for all-time. null when none exist, so a
   * missing photo leaves no element, no broken-image icon and no gap. A
   * photo that fails to load is removed again.
   */
  private buildFaces(
    artists: readonly { id: string; logoUrl?: string }[],
    year: YearOrAllTime,
    onChange: () => void,
  ): HTMLElement | null {
    const urls = artists
      .map(a => this.photoIndex.urlFor(photoKeyFor(a), year))
      .filter((u): u is string => u !== null);
    if (urls.length === 0) return null;
    const faces = document.createElement("span");
    faces.className = "yearly-view__faces";
    for (const url of urls) {
      const img = document.createElement("img");
      img.className = "yearly-view__face";
      img.alt = "";
      img.decoding = "async";
      img.draggable = false;
      img.addEventListener("load", onChange);
      img.addEventListener("error", () => {
        img.remove();
        if (!faces.querySelector("img")) faces.remove();
        onChange();
      });
      img.src = url;
      faces.appendChild(img);
    }
    return faces;
  }

  /**
   * Returns a function that (re)lays out the bars of one cell on the next
   * frame, coalescing calls. Photo widths are only known once each image
   * has loaded, so every load triggers another pass; passes are idempotent.
   */
  private makeLayoutScheduler(barsContainer: HTMLElement): () => void {
    let queued = false;
    const schedule = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (barsContainer.isConnected) this.layoutBars(barsContainer);
      });
    };
    // Bar widths are percentages, so a resize changes what fits. The layout
    // pass never changes the container's own size, so this cannot loop.
    if (typeof ResizeObserver !== "undefined") {
      let lastWidth = -1;
      new ResizeObserver(entries => {
        const w = entries[0]?.contentRect.width ?? 0;
        if (w === lastWidth) return;
        lastWidth = w;
        schedule();
      }).observe(barsContainer);
    }
    // A window resize (zoom, rotation) and late web fonts also change what
    // fits; each listener removes itself once the cell is gone.
    const onChange = () => {
      if (!barsContainer.isConnected) {
        window.removeEventListener("resize", onChange);
        fonts?.removeEventListener?.("loadingdone", onChange);
        return;
      }
      schedule();
    };
    window.addEventListener("resize", onChange);
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.addEventListener?.("loadingdone", onChange);
    fonts?.ready?.then(onChange, () => {});
    return schedule;
  }

  /**
   * Decide, per bar, what stays inside: [logo][name] ... [faces][# label].
   * Measures natural widths with everything inside, plans via
   * planCellLayout (name leaves first, then the # label; names below a bar
   * with its name outside also go outside), then applies the plan.
   */
  private barParts = new WeakMap<HTMLElement, { logo: HTMLElement; name: HTMLElement; stats: HTMLElement }>();

  private layoutBars(barsContainer: HTMLElement): void {
    interface Parts {
      bar: HTMLElement;
      track: HTMLElement;
      logo: HTMLElement;
      name: HTMLElement;
      stats: HTMLElement;
      faces: HTMLElement | null;
    }
    const parts: Parts[] = [];
    for (const row of Array.from(barsContainer.querySelectorAll<HTMLElement>(".yearly-view__row"))) {
      const bar = row.querySelector<HTMLElement>(".yearly-view__bar");
      const track = row.querySelector<HTMLElement>(".yearly-view__bar-track");
      // The name/stats elements are detached while shown outside the bar, so
      // they are remembered per row on the first pass.
      let known = this.barParts.get(row);
      if (!known) {
        const logo = bar?.querySelector<HTMLElement>(".yearly-view__logo");
        const name = bar?.querySelector<HTMLElement>(".yearly-view__name");
        const stats = bar?.querySelector<HTMLElement>(".yearly-view__stats");
        if (!logo || !name || !stats) continue;
        known = { logo, name, stats };
        this.barParts.set(row, known);
      }
      if (!bar || !track) continue;
      const { logo, name, stats } = known;
      const faces = bar.querySelector<HTMLElement>(".yearly-view__faces");
      parts.push({ bar, track, logo, name, stats, faces });
    }

    // Reset every bar to "everything inside" in display order.
    const reset = () => {
      for (const p of parts) {
        p.track.querySelector(".yearly-view__overflow-text")?.remove();
        p.logo.classList.remove("yearly-view__logo--outside");
        if (p.faces) {
          p.faces.hidden = false;
          p.faces.style.width = "";
        }
        p.bar.append(p.logo, p.name, ...(p.faces ? [p.faces] : []), p.stats);
      }
    };
    // Widths as painted, rounded up, so a fractional pixel is never lost;
    // offsetWidth is the fallback where there is no layout box.
    const widthOf = (el: HTMLElement): number =>
      Math.max(el.offsetWidth, Math.ceil(el.getBoundingClientRect().width - 0.01));

    reset();
    let metrics: BarMetrics[] = parts.map(p => {
      const cs = getComputedStyle(p.logo);
      return {
        barWidth: p.bar.clientWidth,
        logoW: widthOf(p.logo) + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0),
        nameW: widthOf(p.name),
        statsW: widthOf(p.stats),
        facesW: p.faces && p.faces.isConnected ? widthOf(p.faces) : 0,
        // The bar track runs to the row end; the bar may be 0 wide before layout.
        outsideRoom: p.track.clientWidth > 0 ? Math.max(0, p.track.clientWidth - p.bar.offsetWidth) : undefined,
      };
    });

    // Plan, apply, then check what the browser actually painted: a bar whose
    // content still overflows is planned again as if it were that much
    // narrower, which moves the next item out. A few passes always settle.
    for (let pass = 0; pass < 4; pass++) {
      if (pass > 0) reset();
      const plans = planCellLayout(metrics);
      parts.forEach((p, i) => this.applyBarPlan(p, plans[i], metrics[i]));
      // An empty bar (everything moved out) cannot be cut, whatever its padding.
      const over = parts.map(p => (p.bar.children.length > 0 ? p.bar.scrollWidth - p.bar.clientWidth : 0));
      if (!over.some(o => o > 0)) break;
      // Never 0 or less: the planner reads that as "no layout yet".
      metrics = metrics.map((m, i) => (over[i] > 0 ? { ...m, barWidth: Math.max(1, m.barWidth - over[i] - 1) } : m));
    }
  }

  private applyBarPlan(
    p: { bar: HTMLElement; track: HTMLElement; logo: HTMLElement; name: HTMLElement; stats: HTMLElement; faces: HTMLElement | null },
    plan: BarPlan,
    metrics: BarMetrics,
  ): void {
    if (p.faces && !plan.showFaces) p.faces.hidden = true;
    else if (p.faces && plan.facesWidth < metrics.facesW) p.faces.style.width = `${plan.facesWidth}px`;
    if (!plan.nameOutside && !plan.statsOutside && !plan.logoOutside) return;

    // Outside the bar the items read in their usual order: logo, name, number.
    const overflow = document.createElement("span");
    overflow.className = "yearly-view__overflow-text";
    overflow.style.left = p.bar.style.width;
    if (plan.outsideWrap && metrics.outsideRoom !== undefined) {
      // Too wide for the room right of the bar: wrap it there instead of running past the row end.
      overflow.classList.add("yearly-view__overflow-text--wrap");
      overflow.style.maxWidth = `${metrics.outsideRoom}px`;
    }
    if (plan.logoOutside) {
      // The same element moves (and comes back on the next pass); outside
      // it renders dark so it reads on the light background.
      p.logo.classList.add("yearly-view__logo--outside");
      overflow.appendChild(p.logo);
    }
    if (plan.nameOutside) {
      const nameSpan = document.createElement("span");
      nameSpan.className = "yearly-view__name yearly-view__name--outside";
      nameSpan.textContent = p.name.textContent ?? "";
      overflow.appendChild(nameSpan);
      p.name.remove();
    }
    if (plan.statsOutside) {
      const statsSpan = document.createElement("span");
      statsSpan.className = "yearly-view__overflow-stats";
      statsSpan.textContent = p.stats.textContent ?? "";
      overflow.appendChild(statsSpan);
      p.stats.remove();
    }
    p.track.appendChild(overflow);
  }

  /** Compute release-level year data for Songs mode */
  private computeYearDataSongs(year: YearOrAllTime, limit: number = 10): YearlySongEntry[] {
    if (!this.dataStore) return [];
    const entries: YearlySongEntry[] = [];
    const processedReleases = new Set<string>();

    for (const [artistId, artist] of this.dataStore.artists) {
      for (const release of artist.releases) {
        // Deduplicate multi-artist releases: only process from the first artist in artistIds
        if (release.artistIds.length > 1 && release.artistIds[0] !== artistId) continue;

        // Skip if already processed this release
        const dedupeKey = `${release.artistIds[0]}::${release.id}`;
        if (processedReleases.has(dedupeKey)) continue;
        processedReleases.add(dedupeKey);

        let points = 0;
        let wins = 0;
        let appearances = 0;
        for (const [date, entry] of release.dailyValues) {
          if (this.dateInYear(date, year)) {
            if (this.sourceFilter === "all" || entry.source === this.sourceFilter) {
              points += entry.value;
              // Appearances: one credit per (date, source) chart entry for this release
              appearances += 1;
            }

            // Count wins: check if this artist won on this (date, source)
            // and this release was the top-value release for that artist on this date
            const dateWins = this.dataStore.chartWins.get(date);
            if (dateWins) {
              const sourceWins = dateWins.get(entry.source);
              if (sourceWins && sourceWins.artistIds.includes(artistId)) {
                if (this.sourceFilter === "all" || entry.source === this.sourceFilter) {
                  // Check if this release is the highest-value one for this artist on this date
                  let isTopRelease = true;
                  for (const otherRelease of artist.releases) {
                    if (otherRelease.id === release.id) continue;
                    const otherEntry = otherRelease.dailyValues.get(date);
                    if (otherEntry && otherEntry.source === entry.source && otherEntry.value > entry.value) {
                      isTopRelease = false;
                      break;
                    }
                  }
                  if (isTopRelease) {
                    wins++;
                  }
                }
              }
            }
          }
        }
        if (points <= 0) continue;

        // Resolve co-artists
        const resolved = resolveArtists(release.artistIds, this.dataStore, artist);

        // Apply generation filter
        if (this.generationFilter !== "all") {
          const matchesGeneration = resolved.some(a => a.generation === this.generationFilter);
          if (!matchesGeneration) continue;
        }

        // Apply artist filter
        if (this.artistFilter !== "all") {
          const matchesArtist = release.artistIds.includes(this.artistFilter);
          if (!matchesArtist) continue;
        }

        const logoUrls = resolved.map(a => a.logoUrl);
        const artistNames = resolved.map(a => shortenAssociatedActs(a.name));

        entries.push({
          releaseKey: `${artistId}::${release.id}`,
          title: release.title,
          logoUrl: resolved[0]?.logoUrl ?? artist.logoUrl,
          logoUrls,
          artistNames,
          artistType: resolved[0]?.artistType ?? artist.artistType,
          points,
          wins,
          appearances,
          coArtists: resolved,
        });
      }
    }

    entries.sort((a, b) => {
      if (this.metric === "wins") {
        return b.wins - a.wins || b.points - a.points;
      }
      if (this.metric === "appearances") {
        return b.appearances - a.appearances || b.points - a.points;
      }
      return b.points - a.points;
    });

    if (this.metric === "wins") {
      return entries.filter(e => e.wins > 0).slice(0, limit);
    }
    return entries.slice(0, limit);
  }

  private getYears(): number[] {
    if (!this.dataStore) return [];
    const yearSet = new Set<number>();
    for (const date of this.dataStore.dates) {
      yearSet.add(parseInt(date.substring(0, 4), 10));
    }
    return Array.from(yearSet).sort((a, b) => b - a); // newest first
  }

  /** Whether a date string belongs to the given year (or any year for all-time) */
  private dateInYear(date: string, year: YearOrAllTime): boolean {
    return year === ALL_TIME || date.startsWith(String(year));
  }

  /** Returns the metric value for an entry under the current metric */
  private metricValueOf(entry: { points: number; wins: number; appearances: number }): number {
    if (this.metric === "wins") return entry.wins;
    if (this.metric === "appearances") return entry.appearances;
    return entry.points;
  }

  /** Formats the trailing stats label for a bar under the current metric */
  private formatStatsText(entry: { points: number; wins: number; appearances: number }): string {
    if (this.metric === "wins") {
      return entry.wins > 0 ? formatWinCount(entry.wins) : "";
    }
    if (this.metric === "appearances") {
      return `${entry.appearances} ${entry.appearances === 1 ? "entry" : "entries"}`;
    }
    return entry.points.toLocaleString();
  }

  private computeYearData(year: YearOrAllTime, limit: number = 10): YearlyArtistEntry[] {
    if (!this.dataStore) return [];
    const artistPoints = new Map<string, number>();
    const artistWins = new Map<string, number>();
    const artistAppearances = new Map<string, number>();

    // Sum points and count appearances per artist (filtered by source and artist if set).
    // Appearances: one credit per (release, date, source) chart entry — so if two songs
    // charted on the same show/day the artist gets two credits.
    for (const [artistId, artist] of this.dataStore.artists) {
      if (this.artistFilter !== "all" && artistId !== this.artistFilter) continue;
      // Apply generation filter (Artists mode: match the artist's own generation).
      if (this.generationFilter !== "all" && artist.generation !== this.generationFilter) continue;
      let points = 0;
      let appearances = 0;
      for (const release of artist.releases) {
        for (const [date, entry] of release.dailyValues) {
          if (this.dateInYear(date, year)) {
            if (this.sourceFilter === "all" || entry.source === this.sourceFilter) {
              points += entry.value;
              appearances += 1;
            }
          }
        }
      }
      if (points > 0) {
        artistPoints.set(artistId, points);
        artistAppearances.set(artistId, appearances);
      }
    }

    // Count wins per artist (filtered by source and artist if set)
    for (const [date, sourceMap] of this.dataStore.chartWins) {
      if (!this.dateInYear(date, year)) continue;
      for (const [source, winData] of sourceMap) {
        if (this.sourceFilter !== "all" && source !== this.sourceFilter) continue;
        for (const artistId of winData.artistIds) {
          if (this.artistFilter !== "all" && artistId !== this.artistFilter) continue;
          artistWins.set(artistId, (artistWins.get(artistId) ?? 0) + 1);
        }
      }
    }

    // Build entries and sort by points descending
    const entries: YearlyArtistEntry[] = [];
    for (const [artistId, points] of artistPoints) {
      const artist = this.dataStore.artists.get(artistId);
      if (!artist) continue;
      entries.push({
        artistId,
        name: artist.name,
        logoUrl: artist.logoUrl,
        artistType: artist.artistType,
        points,
        wins: artistWins.get(artistId) ?? 0,
        appearances: artistAppearances.get(artistId) ?? 0,
      });
    }

    entries.sort((a, b) => {
      if (this.metric === "wins") {
        // Sort by wins descending, break ties with points
        return b.wins - a.wins || b.points - a.points;
      }
      if (this.metric === "appearances") {
        return b.appearances - a.appearances || b.points - a.points;
      }
      return b.points - a.points;
    });
    // In wins mode, filter out artists with 0 wins
    if (this.metric === "wins") {
      return entries.filter(e => e.wins > 0).slice(0, limit);
    }
    return entries.slice(0, limit);
  }

  private createYearCell(year: YearOrAllTime, rows: GridRow[], globalMax: number): HTMLDivElement {
    const cell = document.createElement("div");
    cell.className = "yearly-view__cell";

    const heading = document.createElement("h2");
    heading.className = "yearly-view__year";
    heading.textContent = this.columnLabel(year);
    cell.appendChild(heading);

    if (rows.length === 0) {
      const empty = document.createElement("div");
      empty.className = "yearly-view__empty";
      empty.textContent = "No data";
      cell.appendChild(empty);
      return cell;
    }

    const barsContainer = document.createElement("div");
    barsContainer.className = "yearly-view__bars";
    const requestLayout = this.makeLayoutScheduler(barsContainer);

    for (let i = 0; i < rows.length; i++) {
      const { entry, rank: displayRank, isPinned } = rows[i];

      // Half-bar-height gap before the pinned (out-of-top-10) row.
      if (isPinned) {
        const gap = document.createElement("div");
        gap.className = "yearly-view__pin-gap";
        barsContainer.appendChild(gap);
      }

      // Click through to the artist's timeline (Artists mode grid). Rendered
      // as an <a> with a real href so the browser handles modifier/middle/
      // right-click natively (open in new tab); a plain click navigates in
      // place via the handler below.
      const rowArtistId = entry.artistId;
      const row = document.createElement("a");
      row.className = "yearly-view__row";
      if (isPinned) row.classList.add("yearly-view__row--pinned");
      row.href = this.artistUrl ? this.artistUrl(rowArtistId) : "#";
      row.style.cursor = "pointer";
      row.addEventListener("click", (e) => {
        if (isNewTabIntent(e)) return; // let the browser open a new tab
        e.preventDefault();
        this.onArtistClick?.(rowArtistId);
      });

      const rank = document.createElement("span");
      rank.className = "yearly-view__rank";
      rank.textContent = `#${displayRank}`;
      rank.style.backgroundColor = ARTIST_TYPE_COLORS[entry.artistType as keyof typeof ARTIST_TYPE_COLORS] ?? "#555";

      const barTrack = document.createElement("div");
      barTrack.className = "yearly-view__bar-track";

      const bar = document.createElement("div");
      bar.className = "yearly-view__bar";
      bar.style.backgroundColor = ARTIST_TYPE_COLORS[entry.artistType as keyof typeof ARTIST_TYPE_COLORS] ?? "#555";
      const metricValue = this.metricValueOf(entry);
      const widthPct = globalMax > 0 ? (metricValue / globalMax) * 100 : 0;
      bar.style.width = `${widthPct}%`;

      const statsText = this.formatStatsText(entry);

      // Logo always goes inside the bar
      const logo = document.createElement("img");
      logo.className = "yearly-view__logo";
      logo.src = entry.logoUrl;
      logo.alt = "";
      logo.onerror = () => {
        const artist = this.dataStore?.artists.get(entry.artistId);
        logo.src = generateFallbackLogoDataUri(artist?.koreanName ?? entry.name);
      };
      bar.appendChild(logo);

      // Put name and stats inside initially — overflow check happens after layout
      const name = document.createElement("span");
      name.className = "yearly-view__name";
      name.textContent = shortenAssociatedActs(entry.name);
      name.title = entry.name;
      bar.appendChild(name);

      const faces = this.buildFaces([{ id: entry.artistId, logoUrl: entry.logoUrl }], year, requestLayout);
      if (faces) bar.appendChild(faces);

      const stats = document.createElement("span");
      stats.className = "yearly-view__stats";
      stats.textContent = statsText;
      bar.appendChild(stats);

      barTrack.appendChild(bar);

      row.appendChild(rank);
      row.appendChild(barTrack);
      barsContainer.appendChild(row);
    }

    cell.appendChild(barsContainer);

    requestLayout();

    return cell;
  }
}

// --- Squarified Treemap Algorithm ---
// Based on Bruls, Huizing, van Wijk (2000)

interface TreemapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function squarify(values: number[], width: number, height: number): TreemapRect[] {
  const total = values.reduce((s, v) => s + v, 0);
  if (total === 0 || values.length === 0) return [];

  // Normalize values so they sum to total area
  const area = width * height;
  const normalized = values.map(v => (v / total) * area);

  const rects: TreemapRect[] = new Array(values.length);
  layoutStrip(normalized, 0, { x: 0, y: 0, w: width, h: height }, rects);
  return rects;
}

function layoutStrip(
  areas: number[],
  startIndex: number,
  container: TreemapRect,
  out: TreemapRect[]
): void {
  if (areas.length === 0) return;
  if (areas.length === 1) {
    out[startIndex] = { x: container.x, y: container.y, w: container.w, h: container.h };
    return;
  }

  // Determine the shorter side of the container
  const shortSide = Math.min(container.w, container.h);

  // Greedily add items to the current row until aspect ratio worsens
  let rowSum = 0;
  let rowItems: number[] = [];
  let bestWorst = Infinity;

  for (let i = 0; i < areas.length; i++) {
    const testRow = [...rowItems, areas[i]];
    const testSum = rowSum + areas[i];
    const worst = worstAspectRatio(testRow, testSum, shortSide);

    if (worst <= bestWorst) {
      rowItems = testRow;
      rowSum = testSum;
      bestWorst = worst;
    } else {
      // Layout current row and recurse on remainder
      const rowContainer = placeRow(rowItems, rowSum, startIndex, container, out);
      layoutStrip(areas.slice(i), startIndex + i, rowContainer, out);
      return;
    }
  }

  // All items fit in one row
  placeRow(rowItems, rowSum, startIndex, container, out);
}

function worstAspectRatio(row: number[], rowSum: number, shortSide: number): number {
  const rowWidth = rowSum / shortSide;
  let worst = 0;
  for (const area of row) {
    const h = area / rowWidth;
    const ratio = Math.max(rowWidth / h, h / rowWidth);
    if (ratio > worst) worst = ratio;
  }
  return worst;
}

function placeRow(
  row: number[],
  rowSum: number,
  startIndex: number,
  container: TreemapRect,
  out: TreemapRect[]
): TreemapRect {
  const { x, y, w, h } = container;
  const horizontal = w >= h; // lay row along the shorter side

  if (horizontal) {
    // Row fills from left, items stack vertically
    const rowWidth = rowSum / h;
    let cy = y;
    for (let i = 0; i < row.length; i++) {
      const itemHeight = row[i] / rowWidth;
      out[startIndex + i] = { x, y: cy, w: rowWidth, h: itemHeight };
      cy += itemHeight;
    }
    // Remaining container is to the right
    return { x: x + rowWidth, y, w: w - rowWidth, h };
  } else {
    // Row fills from top, items stack horizontally
    const rowHeight = rowSum / w;
    let cx = x;
    for (let i = 0; i < row.length; i++) {
      const itemWidth = row[i] / rowHeight;
      out[startIndex + i] = { x: cx, y, w: itemWidth, h: rowHeight };
      cx += itemWidth;
    }
    // Remaining container is below
    return { x, y: y + rowHeight, w, h: h - rowHeight };
  }
}

// Export for testing
export { squarify, type TreemapRect };
