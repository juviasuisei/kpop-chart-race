/**
 * @vitest-environment jsdom
 */

/**
 * Show K-Pop (Arirang TV, Mondays) is registered as chart source "show_kpop"
 * everywhere a source is listed: Airtable name map, data-loader validation,
 * toolbar filter, episode browser and artist timeline.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync } from "node:fs";
import { SHOW_NAME_MAP, toChartSource } from "../../src/airtable/show-name-map.ts";
import { validateArtistEntry } from "../../src/data-loader.ts";
import { Toolbar } from "../../src/toolbar.ts";
import { EventBus } from "../../src/event-bus.ts";
import { FilterStateManager } from "../../src/filter-state-manager.ts";
import { EpisodeBrowser } from "../../src/views/episode-browser.ts";
import { ArtistTimeline } from "../../src/views/artist-timeline.ts";
import type { DataStore, ParsedArtist } from "../../src/models.ts";

const LABEL = "Arirang TV Show K-Pop";

function makeStore(): DataStore {
  const artist: ParsedArtist = {
    id: "artist-a",
    name: "Artist Alpha",
    artistType: "girl_group",
    generation: 4,
    logoUrl: "assets/logos/artist_a.svg",
    releases: [
      {
        id: "song-a",
        title: "Song A",
        artistIds: ["artist-a"],
        dailyValues: new Map([["2024-01-08", { value: 4000, source: "show_kpop", episode: 7 }]]),
        embeds: new Map(),
      },
    ],
    albumReleases: [],
  };
  return {
    artists: new Map([["artist-a", artist]]),
    dates: ["2024-01-08"],
    startDate: "2024-01-08",
    endDate: "2024-01-08",
    firstAppearance: new Map([["artist-a", "2024-01-08"]]),
    chartWins: new Map(),
    releaseWinDates: new Map(),
  };
}

describe("Show K-Pop registration", () => {
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });
  afterEach(() => {
    document.body.removeChild(container);
  });

  it("maps the Airtable name to show_kpop (not the generic fallback show_k_pop)", () => {
    expect(SHOW_NAME_MAP.get("Show K-Pop")).toBe("show_kpop");
    expect(toChartSource("Show K-Pop")).toBe("show_kpop");
  });

  it("does not warn about show_kpop as an unknown ChartSource", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const entry = {
      name: "X",
      artistType: "girl_group",
      generation: 4,
      releases: [
        {
          title: "T",
          dailyValues: { "2024-01-08": { value: 1, source: "show_kpop", episode: 1 } },
          embeds: {},
        },
      ],
    };
    expect(validateArtistEntry(entry, "x.json")).toBe(true);
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("Unknown ChartSource"));
    warn.mockRestore();
  });

  it("offers Show K-Pop in the toolbar source dropdown", () => {
    const eventBus = new EventBus();
    const toolbar = new Toolbar(eventBus, new FilterStateManager(eventBus));
    toolbar.mount(container);
    const opts = Array.from(
      container.querySelectorAll('[data-control="source"] option'),
    ) as HTMLOptionElement[];
    const kpop = opts.find((o) => o.value === "show_kpop");
    expect(kpop?.textContent).toBe("Show K-Pop");
    toolbar.unmount();
  });

  it("ships the logo file", () => {
    expect(existsSync("public/assets/sources/show_kpop.png")).toBe(true);
  });

  it("episode browser shows the network name and logo", () => {
    const browser = new EpisodeBrowser();
    browser.mount(container, makeStore());
    expect(container.querySelector(".episode-card__show-name")?.textContent).toBe(LABEL);
    const logo = container.querySelector(".episode-card img[alt='" + LABEL + "']") as HTMLImageElement | null;
    expect(logo).not.toBeNull();
    expect(logo!.getAttribute("src")).toBe("assets/sources/show_kpop.png");
    browser.unmount();
  });

  it("artist timeline shows the network name and logo", () => {
    const timeline = new ArtistTimeline();
    timeline.mount(container, makeStore(), "artist-a");
    expect(container.textContent).toContain(`${LABEL} Ep.7`);
    const logo = container.querySelector(`img[alt='${LABEL}']`) as HTMLImageElement | null;
    expect(logo).not.toBeNull();
    expect(logo!.getAttribute("src")).toBe("assets/sources/show_kpop.png");
    timeline.unmount();
  });
});
