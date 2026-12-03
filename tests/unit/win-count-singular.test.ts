/**
 * @vitest-environment jsdom
 */

/**
 * "1 win" / "2 wins": every rendered win COUNT uses the singular noun for 1.
 * Covers the shared helper, the line-chart label line and the yearly stats text.
 * (Trophy count, crown alt texts: artist-trophies / episode-browser /
 * artist-timeline-song-win-attribution tests.)
 */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { computeChartWins } from "../../src/chart-engine.ts";
import type { DataStore, ParsedArtist } from "../../src/models.ts";
import { formatWinCount, formatLineStats } from "../../src/utils.ts";
import { YearlyView } from "../../src/yearly-view.ts";

describe("formatWinCount", () => {
  it("is singular only for exactly 1", () => {
    expect(formatWinCount(0)).toBe("0 wins");
    expect(formatWinCount(1)).toBe("1 win");
    expect(formatWinCount(2)).toBe("2 wins");
    expect(formatWinCount(12)).toBe("12 wins");
  });
});

describe("formatLineStats (line chart end label)", () => {
  it("omits wins at 0", () => {
    expect(formatLineStats(1500, 0)).toBe("1,500");
  });
  it("says 1 win, not 1 Wins", () => {
    expect(formatLineStats(1500, 1)).toBe("1,500 \u00B7 1 win");
  });
  it("says N wins for N > 1", () => {
    expect(formatLineStats(1500, 2)).toBe("1,500 \u00B7 2 wins");
  });
});

describe("yearly view stats text", () => {
  const stats = (wins: number, metric: string) => {
    const v: any = Object.create(YearlyView.prototype);
    v.metric = metric;
    return v.formatStatsText({ points: 10, wins, appearances: 3 });
  };
  it("uses singular for one win under the Wins metric", () => {
    expect(stats(1, "wins")).toBe("1 win");
    expect(stats(2, "wins")).toBe("2 wins");
    expect(stats(0, "wins")).toBe("");
  });
});

describe("yearly view hover tooltips (Wins metric)", () => {
  const D = ["2025-03-02", "2025-03-09"];
  const mk = (id: string, vals: Record<string, [number, string]>): ParsedArtist => ({
    id, name: id, artistType: "girl_group", generation: 4, logoUrl: "", albumReleases: [],
    releases: [{ id: id + "-r", title: id + " Song", artistIds: [id], embeds: new Map(),
      dailyValues: new Map(Object.entries(vals).map(([d, [v, s]]) => [d, { value: v, source: s, episode: 1 }])) }],
  }) as unknown as ParsedArtist;
  const a = mk("solo", { [D[0]]: [900, "inkigayo"] }); // 1 win
  const b = mk("duo", { [D[0]]: [500, "music_bank"], [D[1]]: [950, "music_bank"] }); // 2 wins
  const ds = {
    artists: new Map([[a.id, a], [b.id, b]]), dates: D, startDate: D[0], endDate: D[1],
    firstAppearance: new Map([["solo", D[0]], ["duo", D[0]]]), chartWins: new Map(), releaseWinDates: new Map(),
  } as unknown as DataStore;
  const w = computeChartWins(ds); ds.chartWins = w.chartWins; ds.releaseWinDates = w.releaseWinDates;

  it("shows '1 win' and '2 wins' in the hover tooltip", async () => {
    // jsdom has no layout: give elements a size so the treemap lays its cells out.
    const w0 = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const h0 = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 400 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 300 });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const view = new YearlyView();
    view.mount(container, ds);
    view.setMetric("wins");
    view.setZoom("all"); // treemap layout carries the hover tooltips
    const tips = async (): Promise<string[]> => {
      await new Promise((r) => setTimeout(r, 50));
      const seen: string[] = [];
      for (const el of Array.from(container.querySelectorAll("*"))) {
        el.dispatchEvent(new MouseEvent("mouseenter"));
        const t = document.querySelector(".yearly-treemap__tooltip")?.textContent;
        if (t && !seen.includes(t)) seen.push(t);
      }
      return seen;
    };
    // Artists mode: tooltip is "#rank · name · N win(s)"
    let seen = await tips();
    expect(seen.some((t) => /solo/.test(t) && t.endsWith(" \u00B7 1 win"))).toBe(true);
    expect(seen.some((t) => /duo/.test(t) && t.endsWith(" \u00B7 2 wins"))).toBe(true);
    expect(seen.join("|")).not.toMatch(/1 wins/);
    // Songs mode: tooltip is "#rank · title · artist · N win(s)"
    view.setDisplayMode("songs");
    seen = await tips();
    expect(seen.some((t) => /solo Song/.test(t) && t.endsWith(" \u00B7 1 win"))).toBe(true);
    expect(seen.some((t) => /duo Song/.test(t) && t.endsWith(" \u00B7 2 wins"))).toBe(true);
    expect(seen.join("|")).not.toMatch(/1 wins/);
    view.unmount();
    container.remove();
    if (w0) Object.defineProperty(HTMLElement.prototype, "clientWidth", w0);
    if (h0) Object.defineProperty(HTMLElement.prototype, "clientHeight", h0);
  });
});

describe("no ad hoc win pluralisation left in src", () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) { if (f !== "prototype") walk(p); }
      else if (p.endsWith(".ts")) files.push(p);
    }
  };
  walk(join(process.cwd(), "src")); // vitest root = repo root
  it("has no 'win(s)', '} Wins' or inline win/wins ternary", () => {
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/win\(s\)/);
      expect(text, f).not.toMatch(/\}\s*Wins`/);
      if (!f.endsWith("utils.ts")) expect(text, f).not.toMatch(/["'`]win["'`]\s*:\s*["'`]wins["'`]/);
      expect(text, f).not.toMatch(/\}\s+wins`/);
    }
  });
});
