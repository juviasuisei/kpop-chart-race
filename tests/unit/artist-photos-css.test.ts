import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// jsdom does not apply stylesheets, so the photo sizing rules are checked
// in the source: bar height minus 2px, bottom-aligned, width from the image.
describe('artist photo CSS', () => {
  const css = readFileSync(resolve(__dirname, '../../src/style.css'), 'utf8');
  const rule = (sel: string) => {
    const i = css.indexOf(`${sel} {`);
    expect(i).toBeGreaterThanOrEqual(0);
    return css.slice(i, css.indexOf('}', i));
  };
  it('scales each photo to the bar height minus 2px with automatic width', () => {
    const r = rule('.yearly-view__face');
    expect(r).toContain('height: calc(100% - 2px)');
    expect(r).toContain('width: auto');
  });
  it('bottom-aligns and right-aligns the strip, clipping on the left', () => {
    const r = rule('.yearly-view__faces');
    expect(r).toContain('align-items: flex-end');
    expect(r).toContain('margin-left: auto');
    expect(r).toContain('justify-content: flex-end');
    expect(r).toContain('overflow: hidden');
  });
});
