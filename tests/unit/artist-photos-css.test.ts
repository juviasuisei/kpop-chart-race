import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// jsdom does not apply stylesheets, so the photo sizing rules are checked
// in the source: full bar height, width from the image.
describe('artist photo CSS', () => {
  const css = readFileSync(resolve(__dirname, '../../src/style.css'), 'utf8');
  const rule = (sel: string) => {
    // Match the selector at the start of a line so a compound selector that
    // merely ends with it is not picked up.
    const m = new RegExp(`(^|\\n)${sel.replace(/[.[\]()+]/g, '\\$&')} \\{([^}]*)\\}`).exec(css);
    expect(m).not.toBeNull();
    return m![2];
  };
  it('scales each photo to the full bar height with automatic width', () => {
    const r = rule('.yearly-view__face');
    expect(r).toMatch(/\bheight: 100%;/);
    expect(r).not.toContain('calc(100% - 2px)');
    expect(r).toContain('width: auto');
  });
  it('gives the bar no vertical padding, so full-height photos touch its edges', () => {
    const r = rule('.yearly-view__bar');
    expect(r).toContain('padding: 0 6px');
    expect(rule('.yearly-view__faces')).toContain('align-self: stretch');
  });
  it('hides a strip marked hidden and keeps the label right-aligned then', () => {
    expect(rule('.yearly-view__faces[hidden]')).toContain('display: none');
    expect(rule('.yearly-view__faces:not([hidden]) + .yearly-view__stats')).toContain('margin-left: 0');
  });
  it('keeps the strip box right-aligned but shows its LEFT part, clipping the overflow on the right', () => {
    const r = rule('.yearly-view__faces');
    expect(r).toContain('align-items: flex-end');
    expect(r).toContain('margin-left: auto');          // box sits just left of the # label / bar end
    expect(r).toContain('justify-content: flex-start'); // faces start at the box's left edge
    expect(r).not.toContain('justify-content: flex-end');
    expect(r).toContain('overflow: hidden');            // what does not fit is cut off on the right
    // Faces keep their width instead of shrinking, so the overflow really is clipped.
    expect(rule('.yearly-view__face')).toContain('flex-shrink: 0');
  });

  it('shows at most two sets of bars across, and one when there is no room for two', () => {
    const r = rule('.yearly-view');
    // Each column is at least half the row (so never three), and at least
    // 450px (so it drops to one column when two would be narrower than that).
    expect(r).toContain('--yearly-gap: 1.5rem');
    // ...but never wider than the row itself, so a narrow screen never scrolls sideways.
    expect(r).toContain('grid-template-columns: repeat(auto-fill, minmax(min(100%, max(450px, calc((100% - var(--yearly-gap)) / 2 - 0.5px))), 1fr))');
    expect(r).toContain('gap: var(--yearly-gap)');
  });

  it('never lets a cell grow past its column, so long names and photos cannot force sideways scrolling', () => {
    // A grid item's automatic minimum is its min-content width (nowrap names, photo strips).
    expect(rule('.yearly-view__cell')).toContain('min-width: 0');
    // The phone layout's single column has a 0 minimum too.
    expect(css).toMatch(/@media \(max-width: 767px\) \{\s*\.yearly-view \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  });

  it('lets an outside name flagged to wrap break onto more lines instead of running on', () => {
    expect(rule('.yearly-view__overflow-text--wrap')).toContain('white-space: normal');
    const n = rule('.yearly-view__overflow-text--wrap .yearly-view__name--outside');
    expect(n).toContain('white-space: normal');
    expect(n).toContain('overflow-wrap: anywhere');
    expect(n).toContain('min-width: 0');
  });

  it('All-Time set: black heading, black border, no background (mercurje)', () => {
    const c = rule('.yearly-view__cell--all-time');
    expect(c).toContain('background: transparent');
    expect(c).toContain('border-color: #000');
    expect(c).not.toMatch(/rgba\(0, 100, 200/);
    expect(rule('.yearly-view__cell--all-time .yearly-view__year')).toContain('color: #000');
  });

  it('renders a logo moved outside the bar black (alpha kept), inside it stays as is', () => {
    expect(rule('.yearly-view__logo--outside')).toContain('filter: brightness(0)');
    expect(rule('.yearly-view__logo')).not.toContain('filter');
  });
});
