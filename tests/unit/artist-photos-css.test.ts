import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// jsdom does not apply stylesheets, so the photo sizing rules are checked
// in the source: bar height minus 2px, bottom-aligned, width from the image.
describe('artist photo CSS', () => {
  const css = readFileSync(resolve(__dirname, '../../src/style.css'), 'utf8');
  const rule = (sel: string) => {
    // Match the selector at the start of a line so a compound selector that
    // merely ends with it is not picked up.
    const m = new RegExp(`(^|\\n)${sel.replace(/[.[\]()+]/g, '\\$&')} \\{([^}]*)\\}`).exec(css);
    expect(m).not.toBeNull();
    return m![2];
  };
  it('scales each photo to the bar height minus 2px with automatic width', () => {
    const r = rule('.yearly-view__face');
    expect(r).toContain('height: calc(100% - 2px)');
    expect(r).toContain('width: auto');
  });
  it('hides a strip marked hidden and keeps the label right-aligned then', () => {
    expect(rule('.yearly-view__faces[hidden]')).toContain('display: none');
    expect(rule('.yearly-view__faces:not([hidden]) + .yearly-view__stats')).toContain('margin-left: 0');
  });
  it('bottom-aligns and right-aligns the strip, clipping on the left', () => {
    const r = rule('.yearly-view__faces');
    expect(r).toContain('align-items: flex-end');
    expect(r).toContain('margin-left: auto');
    expect(r).toContain('justify-content: flex-end');
    expect(r).toContain('overflow: hidden');
  });
});
