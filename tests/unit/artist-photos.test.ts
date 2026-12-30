import { describe, it, expect } from 'vitest';
import { parseArtistPhotoFile, createArtistPhotoIndex } from '../../src/artist-photos.ts';

describe('parseArtistPhotoFile', () => {
  it('splits artist id and year, allowing underscores in the id', () => {
    expect(parseArtistPhotoFile('hearts2hearts_2026.png')).toEqual({ artistId: 'hearts2hearts', year: 2026 });
    expect(parseArtistPhotoFile('izone_yena_2026.png')).toEqual({ artistId: 'izone_yena', year: 2026 });
  });
  it.each(['bts.png', 'bts_26.png', 'bts_2026.jpg', 'bts_2026.PNG', '_2026.png', 'bts_2026.png.bak', 'bts_20260.png', 'a/b_2026.png'])(
    'rejects %s',
    (name) => expect(parseArtistPhotoFile(name)).toBeNull(),
  );
});

describe('createArtistPhotoIndex', () => {
  const idx = createArtistPhotoIndex(['a_2024.png', 'a_2026.png', 'a_2025.png', 'b_2023.png', 'junk.txt']);
  it('matches the exact year only', () => {
    expect(idx.urlFor('a', 2025)).toBe('assets/artists/a_2025.png');
    expect(idx.urlFor('a', 2023)).toBeNull();
    expect(idx.urlFor('b', 2026)).toBeNull();
  });
  it('uses the latest year for all-time', () => {
    expect(idx.urlFor('a', 'all-time')).toBe('assets/artists/a_2026.png');
    expect(idx.urlFor('b', 'all-time')).toBe('assets/artists/b_2023.png');
  });
  it('returns null for artists without a photo', () => {
    expect(idx.urlFor('zzz', 2026)).toBeNull();
    expect(idx.urlFor('zzz', 'all-time')).toBeNull();
  });
  it('is exact on the artist id (case-sensitive) and ignores prototype keys', () => {
    expect(idx.urlFor('A', 2026)).toBeNull();
    expect(idx.urlFor('__proto__', 'all-time')).toBeNull();
    expect(idx.urlFor('constructor', 2026)).toBeNull();
  });
});

import { photoKeyFor } from '../../src/artist-photos.ts';

describe('photoKeyFor', () => {
  it('uses the logo file name, not the artist id', () => {
    expect(photoKeyFor({ id: 'yena-izone', logoUrl: 'assets/logos/izone_yena.svg' })).toBe('izone_yena');
  });
  it('falls back to the id when the logo URL has another shape', () => {
    expect(photoKeyFor({ id: 'bts', logoUrl: 'data:image/svg+xml;base64,AAAA' })).toBe('bts');
    expect(photoKeyFor({ id: 'bts' })).toBe('bts');
  });
});
