/**
 * The artist header column centers the name box (align-items: center), but a
 * box that is centered does not center its own lines: a shorter second line
 * (the associated-acts list) left-aligns inside it. jsdom has no layout engine,
 * so this asserts the declared CSS in src/style.css rather than a rendered position.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(__dirname, "../../src/style.css"), "utf8");

/** Declarations of the top-level (non-media-query) rule for a selector. */
function topLevelRule(selector: string): string {
  const stripped = css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  const re = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`);
  const m = re.exec(stripped);
  if (!m) throw new Error(`rule not found: ${selector}`);
  return m[1];
}

describe("artist header name block alignment", () => {
  it("header column centers the name box", () => {
    expect(topLevelRule(".artist-timeline__header")).toMatch(/align-items:\s*center/);
  });
  it("centers the text lines inside the name box (acts line follows the name)", () => {
    expect(topLevelRule(".artist-timeline__name")).toMatch(/text-align:\s*center/);
  });
  it("acts line does not override the centering", () => {
    expect(topLevelRule(".artist-timeline__acts")).not.toMatch(/text-align:\s*(left|start|justify)/);
  });
});
