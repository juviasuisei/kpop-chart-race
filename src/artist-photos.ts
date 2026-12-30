/**
 * Artist face photos for the Yearly view bars.
 *
 * Files live in public/assets/artists/ and are named `<artistId>_<YYYY>.png`
 * (artistId = the same id the logos use). A static site has no directory
 * listing, so the file names are baked in at build time by the
 * `artist-photo-files` Vite plugin (see vite.config.ts) and indexed here.
 * Pure (no DOM) so selection can be tested on its own.
 */

export const ARTIST_PHOTO_DIR = "assets/artists";

const FILE_RE = /^([^/\\]+)_(\d{4})\.png$/;

export interface ParsedArtistPhoto {
  artistId: string;
  year: number;
}

/** Parse `<artistId>_<YYYY>.png`; null for anything else. */
export function parseArtistPhotoFile(file: string): ParsedArtistPhoto | null {
  const m = FILE_RE.exec(file);
  if (!m) return null;
  return { artistId: m[1], year: Number(m[2]) };
}

/**
 * The file key photos are named by: the same id the artist's logo uses, i.e.
 * the basename of `assets/logos/<key>.svg`. Falls back to the artist id when
 * the logo URL does not have that shape.
 */
export function photoKeyFor(artist: { id: string; logoUrl?: string }): string {
  const m = /(?:^|\/)assets\/logos\/([^/]+)\.svg$/.exec(artist.logoUrl ?? "");
  return m ? m[1] : artist.id;
}

export interface ArtistPhotoIndex {
  /**
   * URL of the artist's photo for `year` (exact match), or for "all-time" the
   * latest year available. null when there is no such photo.
   */
  urlFor(photoKey: string, year: number | "all-time"): string | null;
}

export function createArtistPhotoIndex(files: readonly string[]): ArtistPhotoIndex {
  // Map (not a plain object) so ids such as "constructor" cannot hit prototype keys.
  const byArtist = new Map<string, Map<number, string>>();
  for (const file of files) {
    const parsed = parseArtistPhotoFile(file);
    if (!parsed) continue;
    let years = byArtist.get(parsed.artistId);
    if (!years) byArtist.set(parsed.artistId, (years = new Map()));
    years.set(parsed.year, `${ARTIST_PHOTO_DIR}/${encodeURIComponent(file)}`);
  }
  return {
    urlFor(photoKey, year) {
      const years = byArtist.get(photoKey);
      if (!years) return null;
      if (year === "all-time") return years.get(Math.max(...years.keys())) ?? null;
      return years.get(year) ?? null;
    },
  };
}
