import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { albumReleaseLabel } from '../../src/views/artist-timeline.ts';

const arbDate = fc.constantFrom('2020-11-17', '2022-05-02', '2023-05-08');
const arbDebut = fc.option(arbDate, { nil: undefined });
const arbIds = (min: number, max: number) =>
  fc.uniqueArray(fc.constantFrom('a', 'b', 'c', 'd', 'e'), { minLength: min, maxLength: max });

describe('albumReleaseLabel', () => {
  it('any release with at least 2 artists is COLLABORATION', () => {
    fc.assert(
      fc.property(arbDate, arbDebut, fc.boolean(), arbIds(2, 5), (date, debut, isSingle, artistIds) => {
        expect(albumReleaseLabel({ date, isSingle, artistIds }, debut)).toBe('COLLABORATION');
      }),
    );
  });

  it('a release with one artist keeps DEBUT > SINGLE > COMEBACK precedence', () => {
    fc.assert(
      fc.property(arbDate, arbDebut, fc.boolean(), arbIds(1, 1), (date, debut, isSingle, artistIds) => {
        const expected = debut && date === debut ? 'DEBUT' : isSingle ? 'SINGLE' : 'COMEBACK';
        expect(albumReleaseLabel({ date, isSingle, artistIds }, debut)).toBe(expected);
      }),
    );
  });

  it('the same artist listed twice is not a collaboration', () => {
    expect(albumReleaseLabel({ date: '2023-05-08', isSingle: false, artistIds: ['a', 'a'] }, undefined)).toBe('COMEBACK');
    expect(albumReleaseLabel({ date: '2023-05-08', isSingle: false, artistIds: [] }, undefined)).toBe('COMEBACK');
  });
});
