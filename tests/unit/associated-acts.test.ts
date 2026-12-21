/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { parseAssociatedActs, shortenAssociatedActs, formatMoreActs } from "../../src/utils.ts";
import { ArtistTimeline } from "../../src/views/artist-timeline.ts";
import { formatCoArtistLabel } from "../../src/co-artist-resolver.ts";
import { YearlyView } from "../../src/yearly-view.ts";
import type { DataStore, ParsedArtist } from "../../src/models.ts";

describe("parseAssociatedActs", () => {
  it("returns no acts for a plain name", () => {
    expect(parseAssociatedActs("aespa")).toEqual({ base: "aespa", acts: [], raw: "" });
  });
  it("parses one act", () => {
    expect(parseAssociatedActs("KANGDANIEL [Wanna One]")).toEqual({ base: "KANGDANIEL", acts: ["Wanna One"], raw: "[Wanna One]" });
  });
  it("parses several acts split on the bullet", () => {
    const p = parseAssociatedActs("WOODZ [UNIQ • X1]");
    expect(p.base).toBe("WOODZ");
    expect(p.acts).toEqual(["UNIQ", "X1"]);
    expect(p.raw).toBe("[UNIQ • X1]");
  });
  it("does not split on a slash inside an act name", () => {
    const p = parseAssociatedActs("DJ X [AC/DC • Y]");
    expect(p.acts).toEqual(["AC/DC", "Y"]);
    expect(parseAssociatedActs("DJ X [AC/DC]").acts).toEqual(["AC/DC"]);
    expect(shortenAssociatedActs("DJ X [AC/DC]")).toBe("DJ X [AC/DC]");
    expect(shortenAssociatedActs("DJ X [AC/DC • Y • Z]")).toBe("DJ X [AC/DC (+2 more)]");
    expect(parseAssociatedActs("WOODZ [UNIQ / X1]").acts).toEqual(["UNIQ / X1"]);
  });
  it("ignores empty segments and non-trailing brackets", () => {
    expect(parseAssociatedActs("A [B • ]").acts).toEqual(["B"]);
    expect(parseAssociatedActs("A [B] C").acts).toEqual([]);
    expect(parseAssociatedActs("ALL(H)OURS").acts).toEqual([]);
    expect(parseAssociatedActs("A [B [C • D]]").acts).toEqual([]);
    expect(parseAssociatedActs("A [ ]").acts).toEqual([]);
    expect(parseAssociatedActs("A [B] [C • D]")).toEqual({ base: "A [B]", acts: ["C", "D"], raw: "[C • D]" });
  });
  it("is linear on whitespace-heavy input", () => {
    const t = Date.now();
    const r = parseAssociatedActs("a" + " ".repeat(200000) + "[b • c]");
    expect(r.acts).toEqual(["b", "c"]);
    parseAssociatedActs("a" + " ".repeat(200000) + "]");
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe("formatMoreActs / shortenAssociatedActs", () => {
  it("counts the remainder correctly", () => {
    expect(formatMoreActs(1)).toBe("+1 more");
    expect(formatMoreActs(3)).toBe("+3 more");
  });
  it("leaves plain and single-act names unchanged", () => {
    expect(shortenAssociatedActs("aespa")).toBe("aespa");
    expect(shortenAssociatedActs("JISOO [BLACKPINK]")).toBe("JISOO [BLACKPINK]");
  });
  it("shows the first act and a +N more note when there are several", () => {
    expect(shortenAssociatedActs("WOODZ [UNIQ • X1]")).toBe("WOODZ [UNIQ (+1 more)]");
    expect(shortenAssociatedActs("Bae Jin Young [Wanna One • CIX • Y • Z]")).toBe("Bae Jin Young [Wanna One (+3 more)]");
  });
  it("handles a name that is only a bracket", () => {
    expect(shortenAssociatedActs("[A • B]")).toBe("[A (+1 more)]");
  });
  it("co-artist label shortens each credited name", () => {
    const mk = (id: string, name: string) => ({ id, name, logoUrl: "", artistType: "boy_group" as const, generation: 1 });
    expect(formatCoArtistLabel([mk("a", "WOODZ [UNIQ • X1]"), mk("b", "aespa")])).toBe("WOODZ [UNIQ (+1 more)] • aespa");
  });
});

function artist(id: string, name: string, koreanName?: string): ParsedArtist {
  return {
    id, name, koreanName, artistType: "solo_male", generation: 3, logoUrl: `assets/logos/${id}.svg`,
    debut: "2018",
    releases: [{ id: `${id}-r`, title: "Song", artistIds: [id], dailyValues: new Map([["2024-01-15", { value: 100, source: "inkigayo", episode: 1 }]]), embeds: new Map() }],
    albumReleases: [],
  };
}
function store(list: ParsedArtist[]): DataStore {
  return {
    artists: new Map(list.map(a => [a.id, a])), dates: ["2024-01-15"], startDate: "2024-01-15", endDate: "2024-01-15",
    firstAppearance: new Map(list.map(a => [a.id, "2024-01-15"])), chartWins: new Map(), releaseWinDates: new Map(),
  } as DataStore;
}

describe("artist detail header", () => {
  let container: HTMLElement;
  beforeEach(() => { container = document.createElement("div"); document.body.appendChild(container); });
  afterEach(() => { document.body.removeChild(container); });

  it("multi-act: name (korean) on line one, full list on its own line", () => {
    const a = artist("woodz", "WOODZ [UNIQ • X1]", "조승연");
    const t = new ArtistTimeline();
    t.mount(container, store([a]), "woodz");
    const name = container.querySelector(".artist-timeline__name")!;
    const acts = name.querySelector(".artist-timeline__acts");
    expect(acts?.textContent).toBe("[UNIQ • X1]");
    const first = Array.from(name.childNodes).filter(n => n !== acts).map(n => n.textContent).join("");
    expect(first).toBe("WOODZ (조승연)");
    expect(name.textContent).toBe("WOODZ (조승연)[UNIQ • X1]");
    t.unmount();
  });
  it("single act with native name: native goes between name and bracket, one line", () => {
    const a = artist("kd2", "KANGDANIEL [Wanna One]", "강의건");
    const t = new ArtistTimeline();
    t.mount(container, store([a]), "kd2");
    const name = container.querySelector(".artist-timeline__name")!;
    expect(name.textContent).toBe("KANGDANIEL (강의건) [Wanna One]");
    expect(name.querySelector(".artist-timeline__acts")).toBeNull();
    t.unmount();
  });
  it("multi-act without native name: name on line one, list below", () => {
    const a = artist("w2", "WOODZ [UNIQ • X1]");
    const t = new ArtistTimeline();
    t.mount(container, store([a]), "w2");
    const name = container.querySelector(".artist-timeline__name")!;
    expect(name.querySelector(".artist-timeline__acts")?.textContent).toBe("[UNIQ • X1]");
    expect(name.firstChild?.textContent).toBe("WOODZ");
    t.unmount();
  });
  it("name that is only a bracket, with native name: no leading space", () => {
    const a = artist("only", "[Wanna One]", "강의건");
    const t = new ArtistTimeline();
    t.mount(container, store([a]), "only");
    expect(container.querySelector(".artist-timeline__name")!.textContent).toBe("(강의건) [Wanna One]");
    t.unmount();
  });
  it("single act stays inline and unchanged", () => {
    const a = artist("kd", "KANGDANIEL [Wanna One]");
    const t = new ArtistTimeline();
    t.mount(container, store([a]), "kd");
    const name = container.querySelector(".artist-timeline__name")!;
    expect(name.textContent).toBe("KANGDANIEL [Wanna One]");
    expect(name.querySelector(".artist-timeline__acts")).toBeNull();
    t.unmount();
  });
});

describe("yearly view bar label", () => {
  it("shortens a multi-act name but keeps the full name in a title", () => {
    const c = document.createElement("div");
    document.body.appendChild(c);
    const a = artist("woodz", "WOODZ [UNIQ • X1]");
    const v = new YearlyView();
    v.mount(c, store([a]));
    const el = c.querySelector(".yearly-view__name") as HTMLElement | null;
    expect(el?.textContent).toBe("WOODZ [UNIQ (+1 more)]");
    expect(el?.title).toBe("WOODZ [UNIQ • X1]");
    v.unmount();
    document.body.removeChild(c);
  });
});
