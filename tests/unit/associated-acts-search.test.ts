/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { SearchOverlay } from "../../src/canvas/search-overlay.ts";
import { computeSnapshot } from "../../src/chart-engine.ts";
import type { DataStore, ParsedArtist } from "../../src/models.ts";

function type(overlay: SearchOverlay, container: HTMLElement, text: string): string[] {
  overlay.show();
  const input = container.querySelector("input") as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event("input"));
  return Array.from(container.querySelectorAll(".line-chart-search__item")).map(e => e.textContent ?? "");
}

describe("line chart search with shortened labels", () => {
  const items = [
    { lineId: "a", label: "WOODZ [UNIQ (+1 more)]", fullLabel: "WOODZ [UNIQ / X1]" },
    { lineId: "b", label: "aespa" },
  ];
  it("matches a hidden act through the full label but displays the short label", () => {
    const c = document.createElement("div");
    const o = new SearchOverlay(c);
    o.setItems(items);
    expect(type(o, c, "x1")).toEqual(["WOODZ [UNIQ (+1 more)]"]);
    const titled = c.querySelector(".line-chart-search__item") as HTMLElement;
    expect(titled.title).toBe("WOODZ [UNIQ / X1]");
  });
  it("still matches plain labels", () => {
    const c = document.createElement("div");
    const o = new SearchOverlay(c);
    o.setItems(items);
    expect(type(o, c, "aes")).toEqual(["aespa"]);
  });
});

describe("race snapshot entry names", () => {
  it("computeSnapshot shortens multi-act names for display", () => {
    const mk = (id: string, name: string): ParsedArtist => ({
      id, name, artistType: "solo_male", generation: 3, logoUrl: "x.svg", albumReleases: [],
      releases: [{ id: `${id}-r`, title: "S", artistIds: [id], dailyValues: new Map([["2024-01-15", { value: 10, source: "inkigayo", episode: 1 }]]), embeds: new Map() }],
    });
    const artists = new Map([["w", mk("w", "WOODZ [UNIQ / X1]")], ["k", mk("k", "KANGDANIEL [Wanna One]")]]);
    const ds = { artists, dates: ["2024-01-15"], startDate: "2024-01-15", endDate: "2024-01-15",
      firstAppearance: new Map(), chartWins: new Map(), releaseWinDates: new Map() } as unknown as DataStore;
    const names = computeSnapshot("2024-01-15", ds).entries.map(e => e.artistName).sort();
    expect(names).toEqual(["KANGDANIEL [Wanna One]", "WOODZ [UNIQ (+1 more)]"]);
  });
});
