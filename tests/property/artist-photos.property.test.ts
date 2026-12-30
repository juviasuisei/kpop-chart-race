import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { createArtistPhotoIndex } from '../../src/artist-photos.ts';

const idArb = fc.stringMatching(/^[a-z][a-z0-9_]{0,10}$/);
const yearArb = fc.integer({ min: 1990, max: 2099 });

describe('artist photo year selection', () => {
  it('all-time picks the maximum available year; exact year only otherwise', () => {
    fc.assert(
      fc.property(idArb, fc.uniqueArray(yearArb, { minLength: 1, maxLength: 8 }), yearArb, (id, years, probe) => {
        const idx = createArtistPhotoIndex(years.map(y => `${id}_${y}.png`));
        expect(idx.urlFor(id, 'all-time')).toBe(`assets/artists/${id}_${Math.max(...years)}.png`);
        expect(idx.urlFor(id, probe)).toBe(years.includes(probe) ? `assets/artists/${id}_${probe}.png` : null);
      }),
    );
  });
  it('file order does not matter', () => {
    fc.assert(
      fc.property(idArb, fc.uniqueArray(yearArb, { minLength: 1, maxLength: 6 }), (id, years) => {
        const files = years.map(y => `${id}_${y}.png`);
        const a = createArtistPhotoIndex(files).urlFor(id, 'all-time');
        const b = createArtistPhotoIndex([...files].reverse()).urlFor(id, 'all-time');
        expect(a).toBe(b);
      }),
    );
  });
});
