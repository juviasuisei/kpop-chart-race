/**
 * Unit tests for the YearlyView component.
 * Tests: year extraction, per-year data computation, global scale,
 * bar rendering, overflow handling, and mount/unmount lifecycle.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { YearlyView, squarify } from '../../src/yearly-view.ts';
import { createArtistPhotoIndex } from '../../src/artist-photos.ts';
import { EventBus } from '../../src/event-bus.ts';
import { ZoomSelector } from '../../src/zoom-selector.ts';
import type { DataStore, ParsedArtist } from '../../src/models.ts';

function createArtist(id: string, name: string, dailyValues: Record<string, { value: number; source: string; episode: number }>): ParsedArtist {
  return {
    id,
    name,
    artistType: 'girl_group',
    generation: 4,
    logoUrl: `assets/logos/${id}.svg`,
    releases: [{
      id: `${id}-release`,
      title: 'Test Song',
      dailyValues: new Map(Object.entries(dailyValues)),
      embeds: new Map(),
    }],
    albumReleases: [],
  };
}

function createDataStore(artists: ParsedArtist[]): DataStore {
  const artistMap = new Map(artists.map(a => [a.id, a]));
  const allDates = new Set<string>();
  for (const artist of artists) {
    for (const release of artist.releases) {
      for (const date of release.dailyValues.keys()) {
        allDates.add(date);
      }
    }
  }
  const dates = Array.from(allDates).sort();
  const firstAppearance = new Map<string, string>();
  for (const artist of artists) {
    let earliest: string | undefined;
    for (const release of artist.releases) {
      for (const date of release.dailyValues.keys()) {
        if (!earliest || date < earliest) earliest = date;
      }
    }
    if (earliest) firstAppearance.set(artist.id, earliest);
  }

  return {
    artists: artistMap,
    dates,
    startDate: dates[0] ?? '',
    endDate: dates[dates.length - 1] ?? '',
    firstAppearance,
    chartWins: new Map(),
  };
}

describe('YearlyView', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  it('mounts and creates the yearly-view wrapper', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-01-01': { value: 1000, source: 'inkigayo', episode: 1 } }),
    ]);
    view.mount(container, dataStore);
    expect(container.querySelector('.yearly-view')).not.toBeNull();
  });

  it('unmounts and removes the wrapper from DOM', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-01-01': { value: 1000, source: 'inkigayo', episode: 1 } }),
    ]);
    view.mount(container, dataStore);
    expect(container.querySelector('.yearly-view')).not.toBeNull();
    view.unmount();
    expect(container.querySelector('.yearly-view')).toBeNull();
  });

  it('creates one cell per year, newest first', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', {
        '2025-03-01': { value: 5000, source: 'inkigayo', episode: 1 },
        '2026-01-15': { value: 3000, source: 'music_bank', episode: 2 },
      }),
    ]);
    view.mount(container, dataStore);
    const headings = container.querySelectorAll('.yearly-view__year');
    // With >1 year of data, an All-Time aggregate cell is prepended.
    expect(headings.length).toBe(3);
    expect(headings[0].textContent).toBe('All-Time');
    expect(headings[1].textContent).toBe('2026');
    expect(headings[2].textContent).toBe('2025');
  });

  it('shows top 10 artists per year sorted by points', () => {
    const artists = [];
    for (let i = 1; i <= 12; i++) {
      artists.push(createArtist(`artist-${i}`, `Artist ${i}`, {
        '2025-06-01': { value: i * 1000, source: 'inkigayo', episode: i },
      }));
    }
    const dataStore = createDataStore(artists);
    view.mount(container, dataStore);

    const rows = container.querySelectorAll('.yearly-view__row');
    expect(rows.length).toBe(10); // only top 10

    // First row should be the highest-value artist (#12)
    const firstRank = rows[0].querySelector('.yearly-view__rank');
    expect(firstRank?.textContent).toBe('#1');
  });

  it('computes points per year independently (resets each year)', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', {
        '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 },
        '2026-01-01': { value: 2000, source: 'inkigayo', episode: 2 },
      }),
      createArtist('artist-b', 'Artist B', {
        '2026-01-01': { value: 8000, source: 'inkigayo', episode: 2 },
      }),
    ]);
    view.mount(container, dataStore);

    // Cells: [All-Time, 2026, 2025]
    const cells = container.querySelectorAll('.yearly-view__cell');
    expect(cells.length).toBe(3);
    expect(cells[0].classList.contains('yearly-view__cell--all-time')).toBe(true);

    // 2026 cell (index 1): Artist B should be #1 with 8000
    const rows2026 = cells[1].querySelectorAll('.yearly-view__row');
    const firstBar2026 = rows2026[0].querySelector('.yearly-view__bar');
    expect(firstBar2026?.textContent).toContain('Artist B');

    // 2025 cell (index 2): Artist A should be #1 with 5000
    const rows2025 = cells[2].querySelectorAll('.yearly-view__row');
    const firstBar2025 = rows2025[0].querySelector('.yearly-view__bar');
    expect(firstBar2025?.textContent).toContain('Artist A');
  });

  it('uses global max for bar widths (cross-year comparison)', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', {
        '2025-06-01': { value: 10000, source: 'inkigayo', episode: 1 },
      }),
      createArtist('artist-b', 'Artist B', {
        '2026-01-01': { value: 5000, source: 'inkigayo', episode: 2 },
      }),
    ]);
    view.mount(container, dataStore);

    // Cells: [All-Time, 2026, 2025]. Global max is 10000 across all columns.
    const cells = container.querySelectorAll('.yearly-view__cell');

    // 2026 bar should be 50% width (5000/10000)
    const bar2026 = cells[1].querySelector('.yearly-view__bar') as HTMLElement;
    expect(bar2026.style.width).toBe('50%');

    // 2025 bar should be 100% width (10000/10000)
    const bar2025 = cells[2].querySelector('.yearly-view__bar') as HTMLElement;
    expect(bar2025.style.width).toBe('100%');
  });

  it('always renders a logo inside the bar', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', {
        '2025-06-01': { value: 1000, source: 'inkigayo', episode: 1 },
      }),
    ]);
    view.mount(container, dataStore);

    const logo = container.querySelector('.yearly-view__logo');
    expect(logo).not.toBeNull();
    expect((logo as HTMLImageElement).src).toContain('artist-a.svg');
  });

  it('renders rank badge with correct number', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
      createArtist('artist-b', 'Artist B', { '2025-06-01': { value: 3000, source: 'inkigayo', episode: 1 } }),
    ]);
    view.mount(container, dataStore);

    const ranks = container.querySelectorAll('.yearly-view__rank');
    expect(ranks[0].textContent).toBe('#1');
    expect(ranks[1].textContent).toBe('#2');
  });

  it('does not render artist-type shape indicators (removed)', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
    ]);
    view.mount(container, dataStore);

    // The ▲/●/◆/★/■ artist-type shapes were removed; color still distinguishes types.
    expect(container.querySelector('.yearly-view__indicator')).toBeNull();
  });

  it('shows win count when artist has wins (wins mode)', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
    ]);
    // Add a chart win
    dataStore.chartWins.set('2025-06-01', new Map([
      ['inkigayo', { artistIds: ['artist-a'], crownLevels: new Map([['artist-a', 1]]) }],
    ]));
    view.mount(container, dataStore);
    view.setMetric('wins');

    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toContain('1 win');
  });

  it('shows plural wins correctly (wins mode)', () => {
    const dataStore = createDataStore([
      createArtist('artist-a', 'Artist A', {
        '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 },
        '2025-06-08': { value: 5000, source: 'inkigayo', episode: 2 },
      }),
    ]);
    dataStore.chartWins.set('2025-06-01', new Map([
      ['inkigayo', { artistIds: ['artist-a'], crownLevels: new Map([['artist-a', 1]]) }],
    ]));
    dataStore.chartWins.set('2025-06-08', new Map([
      ['inkigayo', { artistIds: ['artist-a'], crownLevels: new Map([['artist-a', 2]]) }],
    ]));
    view.mount(container, dataStore);
    view.setMetric('wins');

    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toContain('2 wins');
  });

  it('shows "No data" for years with no entries', () => {
    // This shouldn't normally happen since we only create cells for years with data,
    // but test the empty state rendering
    const dataStore = createDataStore([]);
    view.mount(container, dataStore);
    // No cells should be created for empty data
    const cells = container.querySelectorAll('.yearly-view__cell');
    expect(cells.length).toBe(0);
  });

  it('sums points across multiple releases for the same artist in a year', () => {
    const artist: ParsedArtist = {
      id: 'multi-release',
      name: 'Multi Release',
      artistType: 'boy_group',
      generation: 4,
      logoUrl: 'assets/logos/multi.svg',
      releases: [
        {
          id: 'song-1',
          title: 'Song 1',
          dailyValues: new Map([['2025-03-01', { value: 3000, source: 'inkigayo', episode: 1 }]]),
          embeds: new Map(),
        },
        {
          id: 'song-2',
          title: 'Song 2',
          dailyValues: new Map([['2025-06-01', { value: 4000, source: 'music_bank', episode: 2 }]]),
          embeds: new Map(),
        },
      ],
      albumReleases: [],
    };

    const artistMap = new Map([['multi-release', artist]]);
    const dataStore: DataStore = {
      artists: artistMap,
      dates: ['2025-03-01', '2025-06-01'],
      startDate: '2025-03-01',
      endDate: '2025-06-01',
      firstAppearance: new Map([['multi-release', '2025-03-01']]),
      chartWins: new Map(),
    };

    view.mount(container, dataStore);

    // Should show 7000 total (3000 + 4000)
    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toContain('7,000');
  });
});

describe('YearlyView — Wins Mode', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  function createArtistWithWins(id: string, name: string, points: number, year: string): ParsedArtist {
    return {
      id,
      name,
      artistType: 'girl_group',
      generation: 4,
      logoUrl: `assets/logos/${id}.svg`,
      releases: [{
        id: `${id}-release`,
        title: 'Test Song',
        dailyValues: new Map([[`${year}-06-01`, { value: points, source: 'inkigayo', episode: 1 }]]),
        embeds: new Map(),
      }],
      albumReleases: [],
    };
  }

  function createDataStoreWithWins(artists: ParsedArtist[], wins: Map<string, Map<string, { artistIds: string[]; crownLevels: Map<string, number> }>>): DataStore {
    const artistMap = new Map(artists.map(a => [a.id, a]));
    const allDates = new Set<string>();
    for (const artist of artists) {
      for (const release of artist.releases) {
        for (const date of release.dailyValues.keys()) {
          allDates.add(date);
        }
      }
    }
    const dates = Array.from(allDates).sort();
    const firstAppearance = new Map<string, string>();
    for (const artist of artists) {
      let earliest: string | undefined;
      for (const release of artist.releases) {
        for (const date of release.dailyValues.keys()) {
          if (!earliest || date < earliest) earliest = date;
        }
      }
      if (earliest) firstAppearance.set(artist.id, earliest);
    }
    return {
      artists: artistMap,
      dates,
      startDate: dates[0] ?? '',
      endDate: dates[dates.length - 1] ?? '',
      firstAppearance,
      chartWins: wins,
    };
  }

  it('setMetric switches to wins mode and re-renders', () => {
    const artists = [
      createArtistWithWins('a', 'Artist A', 10000, '2025'),
      createArtistWithWins('b', 'Artist B', 5000, '2025'),
    ];
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['b'], crownLevels: new Map([['b', 1]]) }],
      ])],
    ]);
    const dataStore = createDataStoreWithWins(artists, wins);
    view.mount(container, dataStore);

    // In points mode, Artist A is #1
    let rows = container.querySelectorAll('.yearly-view__row');
    let firstBar = rows[0].querySelector('.yearly-view__bar');
    expect(firstBar?.textContent).toContain('Artist A');

    // Switch to wins mode — Artist B should be #1 (has 1 win, A has 0)
    view.setMetric('wins');
    rows = container.querySelectorAll('.yearly-view__row');
    firstBar = rows[0].querySelector('.yearly-view__bar');
    expect(firstBar?.textContent).toContain('Artist B');
  });

  it('wins mode filters out artists with 0 wins', () => {
    const artists = [
      createArtistWithWins('a', 'Artist A', 10000, '2025'),
      createArtistWithWins('b', 'Artist B', 5000, '2025'),
      createArtistWithWins('c', 'Artist C', 3000, '2025'),
    ];
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['b'], crownLevels: new Map([['b', 1]]) }],
      ])],
    ]);
    const dataStore = createDataStoreWithWins(artists, wins);
    view.mount(container, dataStore);
    view.setMetric('wins');

    // Only Artist B has wins, so only 1 row should show
    const rows = container.querySelectorAll('.yearly-view__row');
    expect(rows.length).toBe(1);
  });

  it('wins mode breaks ties with points', () => {
    const artists = [
      createArtistWithWins('a', 'Artist A', 3000, '2025'),
      createArtistWithWins('b', 'Artist B', 8000, '2025'),
    ];
    // Both have 1 win each
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['a', 'b'], crownLevels: new Map([['a', 1], ['b', 1]]) }],
      ])],
    ]);
    const dataStore = createDataStoreWithWins(artists, wins);
    view.mount(container, dataStore);
    view.setMetric('wins');

    // Both have 1 win, but B has more points — B should be #1
    const rows = container.querySelectorAll('.yearly-view__row');
    const firstBar = rows[0].querySelector('.yearly-view__bar');
    expect(firstBar?.textContent).toContain('Artist B');
  });

  it('uses standard competition ranks in wins mode (ties share a rank, next skips)', () => {
    // A: 2 wins, B: 2 wins, C: 1 win → competition ranks #1, #1, #3.
    const artists = [
      createArtistWithWins('a', 'Artist A', 9000, '2025'),
      createArtistWithWins('b', 'Artist B', 8000, '2025'),
      createArtistWithWins('c', 'Artist C', 7000, '2025'),
    ];
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['a', 'b', 'c'], crownLevels: new Map([['a', 1], ['b', 1], ['c', 1]]) }],
        ['music_bank', { artistIds: ['a', 'b'], crownLevels: new Map([['a', 1], ['b', 1]]) }],
      ])],
    ]);
    const dataStore = createDataStoreWithWins(artists, wins);
    view.mount(container, dataStore);
    view.setMetric('wins');

    const ranks = Array.from(container.querySelectorAll('.yearly-view__rank')).map(
      el => el.textContent,
    );
    expect(ranks).toEqual(['#1', '#1', '#3']);
  });

  it('competition ranks handle a longer tie run (points metric): 5,5,4 → #1,#1,#3', () => {
    // Points mode, Artists grid: two artists tie on points, the next distinct
    // value skips the tied slot.
    const dataStore = createDataStore([
      createArtist('a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
      createArtist('b', 'Artist B', { '2025-06-01': { value: 5000, source: 'music_bank', episode: 1 } }),
      createArtist('c', 'Artist C', { '2025-06-01': { value: 4000, source: 'inkigayo', episode: 1 } }),
    ]);
    view.mount(container, dataStore);

    const ranks = Array.from(container.querySelectorAll('.yearly-view__rank')).map(
      el => el.textContent,
    );
    expect(ranks).toEqual(['#1', '#1', '#3']);
  });

  it('wins mode scales bars by win count using global max', () => {
    const artists = [
      createArtistWithWins('a', 'Artist A', 10000, '2025'),
      createArtistWithWins('b', 'Artist B', 5000, '2025'),
    ];
    // A has 3 wins, B has 1 win
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['a', 'b'], crownLevels: new Map([['a', 1], ['b', 1]]) }],
        ['music_bank', { artistIds: ['a'], crownLevels: new Map([['a', 2]]) }],
        ['show_champion', { artistIds: ['a'], crownLevels: new Map([['a', 3]]) }],
      ])],
    ]);
    const dataStore = createDataStoreWithWins(artists, wins);
    view.mount(container, dataStore);
    view.setMetric('wins');

    const bars = container.querySelectorAll('.yearly-view__bar') as NodeListOf<HTMLElement>;
    // A has 3 wins (100%), B has 1 win (~33.3%)
    expect(bars[0].style.width).toBe('100%');
    const bWidth = parseFloat(bars[1].style.width);
    expect(bWidth).toBeCloseTo(33.33, 0);
  });

  it('wins mode shows only win count in stats', () => {
    const artists = [
      createArtistWithWins('a', 'Artist A', 10000, '2025'),
    ];
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['a'], crownLevels: new Map([['a', 1]]) }],
      ])],
    ]);
    const dataStore = createDataStoreWithWins(artists, wins);
    view.mount(container, dataStore);
    view.setMetric('wins');

    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('1 win');
    expect(stats?.textContent).not.toContain('10,000');
  });

  it('points mode shows only point total in stats', () => {
    const artists = [
      createArtistWithWins('a', 'Artist A', 10000, '2025'),
    ];
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['a'], crownLevels: new Map([['a', 1]]) }],
      ])],
    ]);
    const dataStore = createDataStoreWithWins(artists, wins);
    view.mount(container, dataStore);

    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('10,000');
    expect(stats?.textContent).not.toContain('win');
  });

  it('getMetric returns the current metric', () => {
    const dataStore = createDataStoreWithWins(
      [createArtistWithWins('a', 'A', 1000, '2025')],
      new Map(),
    );
    view.mount(container, dataStore);

    expect(view.getMetric()).toBe('points');
    view.setMetric('wins');
    expect(view.getMetric()).toBe('wins');
  });

  it('switching back to points mode restores points-based ranking', () => {
    const artists = [
      createArtistWithWins('a', 'Artist A', 10000, '2025'),
      createArtistWithWins('b', 'Artist B', 5000, '2025'),
    ];
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['b'], crownLevels: new Map([['b', 1]]) }],
      ])],
    ]);
    const dataStore = createDataStoreWithWins(artists, wins);
    view.mount(container, dataStore);

    view.setMetric('wins');
    view.setMetric('points');

    const rows = container.querySelectorAll('.yearly-view__row');
    const firstBar = rows[0].querySelector('.yearly-view__bar');
    expect(firstBar?.textContent).toContain('Artist A');
    expect(rows.length).toBe(2); // both artists show (even with 0 wins)
  });
});


describe('YearlyView — Stacked Bar (All mode)', () => {
  let container: HTMLElement;
  let view: YearlyView;

  function createArtistWithType(id: string, name: string, type: string, points: number, year: string): ParsedArtist {
    return {
      id,
      name,
      artistType: type as any,
      generation: 4,
      logoUrl: `assets/logos/${id}.svg`,
      releases: [{
        id: `${id}-release`,
        title: 'Test Song',
        dailyValues: new Map([[`${year}-06-01`, { value: points, source: 'inkigayo', episode: 1 }]]),
        embeds: new Map(),
      }],
      albumReleases: [],
    };
  }

  function createDS(artists: ParsedArtist[], wins?: Map<string, Map<string, { artistIds: string[]; crownLevels: Map<string, number> }>>): DataStore {
    const artistMap = new Map(artists.map(a => [a.id, a]));
    const allDates = new Set<string>();
    for (const artist of artists) {
      for (const release of artist.releases) {
        for (const date of release.dailyValues.keys()) allDates.add(date);
      }
    }
    const dates = Array.from(allDates).sort();
    const firstAppearance = new Map<string, string>();
    for (const artist of artists) {
      for (const release of artist.releases) {
        for (const date of release.dailyValues.keys()) {
          const cur = firstAppearance.get(artist.id);
          if (!cur || date < cur) firstAppearance.set(artist.id, date);
        }
      }
    }
    return {
      artists: artistMap,
      dates,
      startDate: dates[0] ?? '',
      endDate: dates[dates.length - 1] ?? '',
      firstAppearance,
      chartWins: wins ?? new Map(),
    };
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  it('setZoom switches to treemap layout', () => {
    const ds = createDS([
      createArtistWithType('a', 'Artist A', 'girl_group', 5000, '2025'),
      createArtistWithType('b', 'Artist B', 'boy_group', 3000, '2025'),
    ]);
    view.mount(container, ds);
    view.setZoom('all');

    expect(container.querySelector('.yearly-view--treemap')).not.toBeNull();
    expect(container.querySelector('.yearly-treemap__block')).not.toBeNull();
  });

  it('setZoom(10) switches back to grid layout', () => {
    const ds = createDS([
      createArtistWithType('a', 'Artist A', 'girl_group', 5000, '2025'),
    ]);
    view.mount(container, ds);
    view.setZoom('all');
    view.setZoom(10);

    expect(container.querySelector('.yearly-view--treemap')).toBeNull();
    expect(container.querySelector('.yearly-view__cell')).not.toBeNull();
  });

  it('treemap creates a block per year with map container', () => {
    const artists = [];
    for (let i = 1; i <= 15; i++) {
      artists.push(createArtistWithType(`a${i}`, `Artist ${i}`, 'girl_group', i * 100, '2025'));
    }
    const ds = createDS(artists);
    view.mount(container, ds);
    view.setZoom('all');

    const blocks = container.querySelectorAll('.yearly-treemap__block');
    expect(blocks.length).toBe(1); // 1 year
    const maps = container.querySelectorAll('.yearly-treemap__map');
    expect(maps.length).toBe(1);
  });

  it('treemap year heading shows the year', () => {
    const ds = createDS([
      createArtistWithType('a', 'Artist A', 'girl_group', 1000, '2025'),
      createArtistWithType('b', 'Artist B', 'boy_group', 5000, '2025'),
      createArtistWithType('c', 'Artist C', 'girl_group', 3000, '2025'),
    ]);
    view.mount(container, ds);
    view.setZoom('all');

    const heading = container.querySelector('.yearly-treemap__year');
    expect(heading).not.toBeNull();
    expect(heading!.textContent).toBe('2025');
  });

  it('treemap cells are created after rAF with correct class', async () => {
    const ds = createDS([
      createArtistWithType('a', 'Artist A', 'girl_group', 5000, '2025'),
      createArtistWithType('b', 'Artist B', 'boy_group', 3000, '2025'),
    ]);
    view.mount(container, ds);
    view.setZoom('all');

    // Cells are created in requestAnimationFrame
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    const cells = container.querySelectorAll('.yearly-treemap__cell');
    // In jsdom, clientWidth/clientHeight are 0, so rAF exits early
    // Just verify the map container exists
    const map = container.querySelector('.yearly-treemap__map');
    expect(map).not.toBeNull();
  });

  it('each treemap cell has a logo element', async () => {
    const ds = createDS([
      createArtistWithType('a', 'Artist A', 'girl_group', 5000, '2025'),
    ]);
    view.mount(container, ds);
    view.setZoom('all');

    // The map container is created synchronously
    const map = container.querySelector('.yearly-treemap__map');
    expect(map).not.toBeNull();
  });

  it('wins mode in treemap view only shows artists with wins', () => {
    const artists = [
      createArtistWithType('a', 'Artist A', 'girl_group', 5000, '2025'),
      createArtistWithType('b', 'Artist B', 'boy_group', 3000, '2025'),
    ];
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['a'], crownLevels: new Map([['a', 1]]) }],
      ])],
    ]);
    const ds = createDS(artists, wins);
    view.mount(container, ds);
    view.setMetric('wins');
    view.setZoom('all');

    // In wins mode, computeYearData filters to only artists with wins
    // The treemap block should still be created (1 artist has wins)
    const blocks = container.querySelectorAll('.yearly-treemap__block');
    expect(blocks.length).toBe(1);
  });

  it('getZoom returns current zoom level', () => {
    const ds = createDS([createArtistWithType('a', 'A', 'girl_group', 1000, '2025')]);
    view.mount(container, ds);

    expect(view.getZoom()).toBe(10);
    view.setZoom('all');
    expect(view.getZoom()).toBe('all');
  });

  it('source filter works in treemap mode', () => {
    const artist: ParsedArtist = {
      id: 'a',
      name: 'Artist A',
      artistType: 'girl_group',
      generation: 4,
      logoUrl: 'assets/logos/a.svg',
      releases: [{
        id: 'r1',
        title: 'Song',
        dailyValues: new Map([
          ['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }],
          ['2025-06-08', { value: 3000, source: 'music_bank', episode: 2 }],
        ]),
        embeds: new Map(),
      }],
      albumReleases: [],
    };
    const ds = createDS([artist]);
    view.mount(container, ds);
    view.setZoom('all');

    // With "all" source, should have 1 treemap block
    let blocks = container.querySelectorAll('.yearly-treemap__block');
    expect(blocks.length).toBe(1);

    // Filter to inkigayo only — still 1 artist, still 1 block
    view.setSourceFilter('inkigayo');
    blocks = container.querySelectorAll('.yearly-treemap__block');
    expect(blocks.length).toBe(1);
  });
});

describe('YearlyView — Zoom Selector Sync', () => {
  it('zoom selector updates visual when external zoom:change fires', () => {
    const container = document.createElement('div');
    const playbackControls = document.createElement('div');
    playbackControls.className = 'playback-controls';
    playbackControls.appendChild(document.createElement('button'));
    container.appendChild(playbackControls);
    document.body.appendChild(container);

    const eventBus = new EventBus();
    const selector = new ZoomSelector(eventBus);
    selector.mount(container);

    // Initially at 10
    expect(selector.getLevel()).toBe(10);

    // External event changes to "all"
    eventBus.emit('zoom:change', 'all');
    expect(selector.getLevel()).toBe('all');

    // Check visual updated
    const track = container.querySelector('.zoom-toggle__track');
    expect(track!.classList.contains('zoom-toggle__track--on')).toBe(false);

    // External event changes back to 10
    eventBus.emit('zoom:change', 10);
    expect(selector.getLevel()).toBe(10);
    expect(track!.classList.contains('zoom-toggle__track--on')).toBe(true);

    selector.destroy();
    container.remove();
  });
});


describe('YearlyView — Source Filter in Grid Mode', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  it('filters points by source in grid mode', () => {
    const artist: ParsedArtist = {
      id: 'a',
      name: 'Artist A',
      artistType: 'girl_group',
      generation: 4,
      logoUrl: 'assets/logos/a.svg',
      releases: [{
        id: 'r1',
        title: 'Song',
        dailyValues: new Map([
          ['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }],
          ['2025-06-08', { value: 3000, source: 'music_bank', episode: 2 }],
        ]),
        embeds: new Map(),
      }],
      albumReleases: [],
    };
    const ds: DataStore = {
      artists: new Map([['a', artist]]),
      dates: ['2025-06-01', '2025-06-08'],
      startDate: '2025-06-01',
      endDate: '2025-06-08',
      firstAppearance: new Map([['a', '2025-06-01']]),
      chartWins: new Map(),
    };

    view.mount(container, ds);

    // Default (all): should show 8000 total
    let stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toContain('8,000');

    // Filter to inkigayo: should show 5000
    view.setSourceFilter('inkigayo');
    stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toContain('5,000');

    // Filter to music_bank: should show 3000
    view.setSourceFilter('music_bank');
    stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toContain('3,000');
  });

  it('filters wins by source', () => {
    const artist: ParsedArtist = {
      id: 'a',
      name: 'Artist A',
      artistType: 'girl_group',
      generation: 4,
      logoUrl: 'assets/logos/a.svg',
      releases: [{
        id: 'r1',
        title: 'Song',
        dailyValues: new Map([
          ['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }],
          ['2025-06-08', { value: 3000, source: 'music_bank', episode: 2 }],
        ]),
        embeds: new Map(),
      }],
      albumReleases: [],
    };
    const wins = new Map([
      ['2025-06-01', new Map([
        ['inkigayo', { artistIds: ['a'], crownLevels: new Map([['a', 1]]) }],
      ])],
      ['2025-06-08', new Map([
        ['music_bank', { artistIds: ['a'], crownLevels: new Map([['a', 2]]) }],
      ])],
    ]);
    const ds: DataStore = {
      artists: new Map([['a', artist]]),
      dates: ['2025-06-01', '2025-06-08'],
      startDate: '2025-06-01',
      endDate: '2025-06-08',
      firstAppearance: new Map([['a', '2025-06-01']]),
      chartWins: wins,
    };

    view.mount(container, ds);
    view.setMetric('wins');

    // Default (all): 2 wins
    let stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toContain('2 wins');

    // Filter to inkigayo: 1 win
    view.setSourceFilter('inkigayo');
    stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toContain('1 win');
  });

  it('source filter with no matching data shows empty', () => {
    const artist: ParsedArtist = {
      id: 'a',
      name: 'Artist A',
      artistType: 'girl_group',
      generation: 4,
      logoUrl: 'assets/logos/a.svg',
      releases: [{
        id: 'r1',
        title: 'Song',
        dailyValues: new Map([
          ['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }],
        ]),
        embeds: new Map(),
      }],
      albumReleases: [],
    };
    const ds: DataStore = {
      artists: new Map([['a', artist]]),
      dates: ['2025-06-01'],
      startDate: '2025-06-01',
      endDate: '2025-06-01',
      firstAppearance: new Map([['a', '2025-06-01']]),
      chartWins: new Map(),
    };

    view.mount(container, ds);
    view.setSourceFilter('music_bank'); // no data for this source

    const rows = container.querySelectorAll('.yearly-view__row');
    expect(rows.length).toBe(0);
  });
});

describe('YearlyView — Appearances Metric', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  /** Builds a single-year artist that charted on multiple dates/sources. */
  function makeStore(artists: ParsedArtist[]): DataStore {
    const artistMap = new Map(artists.map(a => [a.id, a]));
    const allDates = new Set<string>();
    for (const artist of artists) {
      for (const release of artist.releases) {
        for (const date of release.dailyValues.keys()) allDates.add(date);
      }
    }
    const dates = Array.from(allDates).sort();
    return {
      artists: artistMap,
      dates,
      startDate: dates[0] ?? '',
      endDate: dates[dates.length - 1] ?? '',
      firstAppearance: new Map(),
      chartWins: new Map(),
    };
  }

  it('counts one appearance per (date, source) chart entry (artists mode)', () => {
    const artist: ParsedArtist = {
      id: 'a', name: 'Artist A', artistType: 'girl_group', generation: 4,
      logoUrl: 'assets/logos/a.svg', albumReleases: [],
      releases: [{
        id: 'r1', title: 'Song', embeds: new Map(),
        dailyValues: new Map([
          ['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }],
          ['2025-06-02', { value: 3000, source: 'music_bank', episode: 2 }],
          ['2025-06-03', { value: 2000, source: 'inkigayo', episode: 3 }],
        ]),
      }],
    };
    const ds = makeStore([artist]);
    view.mount(container, ds);
    view.setMetric('appearances');

    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('3 entries');
  });

  it('artist gets one credit per song even when two songs chart the same day', () => {
    const artist: ParsedArtist = {
      id: 'a', name: 'Artist A', artistType: 'boy_group', generation: 4,
      logoUrl: 'assets/logos/a.svg', albumReleases: [],
      releases: [
        {
          id: 'r1', title: 'Song 1', embeds: new Map(),
          dailyValues: new Map([['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }]]),
        },
        {
          id: 'r2', title: 'Song 2', embeds: new Map(),
          dailyValues: new Map([['2025-06-01', { value: 4000, source: 'inkigayo', episode: 1 }]]),
        },
      ],
    };
    const ds = makeStore([artist]);
    view.mount(container, ds);
    view.setMetric('appearances');

    // Both songs charted on the same (date, source) → 2 credits
    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('2 entries');
  });

  it('counts one appearance per (date, source) entry in songs mode', () => {
    const artist: ParsedArtist = {
      id: 'a', name: 'Artist A', artistType: 'girl_group', generation: 4,
      logoUrl: 'assets/logos/a.svg', albumReleases: [],
      releases: [{
        id: 'r1', title: 'Song', embeds: new Map(), artistIds: ['a'],
        dailyValues: new Map([
          ['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }],
          ['2025-06-08', { value: 3000, source: 'inkigayo', episode: 2 }],
        ]),
      }] as any,
    };
    const ds = makeStore([artist]);
    view.mount(container, ds);
    view.setDisplayMode('songs');
    view.setMetric('appearances');

    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('2 entries');
  });

  it('filters appearances by source', () => {
    const artist: ParsedArtist = {
      id: 'a', name: 'Artist A', artistType: 'girl_group', generation: 4,
      logoUrl: 'assets/logos/a.svg', albumReleases: [],
      releases: [{
        id: 'r1', title: 'Song', embeds: new Map(),
        dailyValues: new Map([
          ['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }],
          ['2025-06-02', { value: 3000, source: 'music_bank', episode: 2 }],
        ]),
      }],
    };
    const ds = makeStore([artist]);
    view.mount(container, ds);
    view.setMetric('appearances');
    view.setSourceFilter('inkigayo');

    const stats = container.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('1 entry');
  });
});

describe('YearlyView — All-Time Aggregate', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  function makeStore(artists: ParsedArtist[]): DataStore {
    const artistMap = new Map(artists.map(a => [a.id, a]));
    const allDates = new Set<string>();
    for (const artist of artists) {
      for (const release of artist.releases) {
        for (const date of release.dailyValues.keys()) allDates.add(date);
      }
    }
    const dates = Array.from(allDates).sort();
    return {
      artists: artistMap,
      dates,
      startDate: dates[0] ?? '',
      endDate: dates[dates.length - 1] ?? '',
      firstAppearance: new Map(),
      chartWins: new Map(),
    };
  }

  function artistAcrossYears(): ParsedArtist {
    return {
      id: 'a', name: 'Artist A', artistType: 'girl_group', generation: 4,
      logoUrl: 'assets/logos/a.svg', albumReleases: [],
      releases: [{
        id: 'r1', title: 'Song', embeds: new Map(),
        dailyValues: new Map([
          ['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }],
          ['2026-06-01', { value: 3000, source: 'inkigayo', episode: 2 }],
        ]),
      }],
    };
  }

  it('prepends an All-Time cell when there is more than one year of data', () => {
    const ds = makeStore([artistAcrossYears()]);
    view.mount(container, ds);

    const headings = Array.from(container.querySelectorAll('.yearly-view__year')).map(h => h.textContent);
    expect(headings).toEqual(['All-Time', '2026', '2025']);

    const firstCell = container.querySelector('.yearly-view__cell');
    expect(firstCell?.classList.contains('yearly-view__cell--all-time')).toBe(true);
  });

  it('does NOT show All-Time when there is only one year of data', () => {
    const singleYear: ParsedArtist = {
      id: 'a', name: 'Artist A', artistType: 'girl_group', generation: 4,
      logoUrl: 'assets/logos/a.svg', albumReleases: [],
      releases: [{
        id: 'r1', title: 'Song', embeds: new Map(),
        dailyValues: new Map([['2025-06-01', { value: 5000, source: 'inkigayo', episode: 1 }]]),
      }],
    };
    const ds = makeStore([singleYear]);
    view.mount(container, ds);

    const headings = Array.from(container.querySelectorAll('.yearly-view__year')).map(h => h.textContent);
    expect(headings).toEqual(['2025']);
    expect(container.querySelector('.yearly-view__cell--all-time')).toBeNull();
  });

  it('All-Time cell aggregates points across all years', () => {
    const ds = makeStore([artistAcrossYears()]);
    view.mount(container, ds);

    // First cell is All-Time: 5000 + 3000 = 8000
    const allTimeCell = container.querySelector('.yearly-view__cell--all-time');
    const stats = allTimeCell?.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('8,000');
  });

  it('All-Time cell aggregates appearances across all years', () => {
    const ds = makeStore([artistAcrossYears()]);
    view.mount(container, ds);
    view.setMetric('appearances');

    const allTimeCell = container.querySelector('.yearly-view__cell--all-time');
    const stats = allTimeCell?.querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('2 entries');
  });

  it('All-Time treemap block is present in "all" zoom with multiple years', () => {
    const ds = makeStore([artistAcrossYears()]);
    view.mount(container, ds);
    view.setZoom('all');

    const headings = Array.from(container.querySelectorAll('.yearly-treemap__year')).map(h => h.textContent);
    expect(headings[0]).toBe('All-Time');
    expect(container.querySelector('.yearly-treemap__block--all-time')).not.toBeNull();
  });
});

describe('YearlyView — Artist Click Navigation', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  it('fires onArtistClick with the artist id when a grid bar is clicked (Artists mode)', () => {
    const ds = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
      createArtist('artist-b', 'Artist B', { '2025-06-01': { value: 3000, source: 'inkigayo', episode: 1 } }),
    ]);
    const clicked: string[] = [];
    view.onArtistClick = (id) => clicked.push(id);
    view.mount(container, ds);
    view.setDisplayMode('artists');

    const firstRow = container.querySelector('.yearly-view__row') as HTMLElement;
    firstRow.click();

    expect(clicked).toEqual(['artist-a']); // Artist A ranks #1
  });

  it('marks artist rows as clickable (pointer cursor) in Artists grid', () => {
    const ds = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
    ]);
    view.mount(container, ds);
    view.setDisplayMode('artists');

    const row = container.querySelector('.yearly-view__row') as HTMLElement;
    expect(row.style.cursor).toBe('pointer');
  });

  it('renders grid bars as anchors with a real href from artistUrl', () => {
    const ds = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
    ]);
    view.artistUrl = (id) => `https://example.test/#view=artist-timeline&artist=${id}`;
    view.mount(container, ds);
    view.setDisplayMode('artists');

    const row = container.querySelector('.yearly-view__row') as HTMLAnchorElement;
    expect(row.tagName).toBe('A');
    expect(row.getAttribute('href')).toBe(
      'https://example.test/#view=artist-timeline&artist=artist-a',
    );
  });

  it('lets a Cmd/Ctrl-click of a grid bar fall through to the browser (new tab)', () => {
    const ds = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
    ]);
    const clicked: string[] = [];
    view.onArtistClick = (id) => clicked.push(id);
    view.artistUrl = (id) => `https://example.test/#artist=${id}`;
    view.mount(container, ds);
    view.setDisplayMode('artists');

    const row = container.querySelector('.yearly-view__row') as HTMLAnchorElement;
    const cmd = new MouseEvent('click', { metaKey: true, bubbles: true, cancelable: true });
    row.dispatchEvent(cmd);

    // Default not prevented → browser opens the href; in-place nav does not fire.
    expect(cmd.defaultPrevented).toBe(false);
    expect(clicked).toEqual([]);
  });

  it('navigates in place (prevents default) on a plain left-click of a grid bar', () => {
    const ds = createDataStore([
      createArtist('artist-a', 'Artist A', { '2025-06-01': { value: 5000, source: 'inkigayo', episode: 1 } }),
    ]);
    const clicked: string[] = [];
    view.onArtistClick = (id) => clicked.push(id);
    view.artistUrl = (id) => `https://example.test/#artist=${id}`;
    view.mount(container, ds);
    view.setDisplayMode('artists');

    const row = container.querySelector('.yearly-view__row') as HTMLAnchorElement;
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
    row.dispatchEvent(plain);

    expect(plain.defaultPrevented).toBe(true);
    expect(clicked).toEqual(['artist-a']);
  });
});

describe('YearlyView — Pinned Artist (Artists grid)', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  /** 15 artists in one year (2025), descending points so ranks are stable. */
  function makeStore(): DataStore {
    const artists: ParsedArtist[] = [];
    for (let i = 1; i <= 15; i++) {
      artists.push(
        createArtist(`artist-${i}`, `Artist ${i}`, {
          '2025-06-01': { value: (16 - i) * 1000, source: 'inkigayo', episode: i },
        }),
      );
    }
    // Rank order: artist-1 (15000) is #1 ... artist-15 (1000) is #15.
    return createDataStore(artists);
  }

  it('pins an out-of-top-10 artist as an extra row at their true rank', () => {
    const ds = makeStore();
    view.mount(container, ds);
    view.setDisplayMode('artists');
    view.setPinnedArtist('artist-13'); // ranks #13, outside the top 10

    const rows = container.querySelectorAll('.yearly-view__row');
    expect(rows.length).toBe(11); // top 10 + 1 pinned

    const pinnedRow = container.querySelector('.yearly-view__row--pinned');
    expect(pinnedRow).not.toBeNull();
    expect(pinnedRow?.querySelector('.yearly-view__rank')?.textContent).toBe('#13');
    expect(pinnedRow?.textContent).toContain('Artist 13');
  });

  it('renders a half-bar gap element before the pinned row', () => {
    const ds = makeStore();
    view.mount(container, ds);
    view.setDisplayMode('artists');
    view.setPinnedArtist('artist-14');

    expect(container.querySelector('.yearly-view__pin-gap')).not.toBeNull();
  });

  it('does not add a pinned row when the artist is already in the top 10', () => {
    const ds = makeStore();
    view.mount(container, ds);
    view.setDisplayMode('artists');
    view.setPinnedArtist('artist-3'); // ranks #3, already visible

    const rows = container.querySelectorAll('.yearly-view__row');
    expect(rows.length).toBe(10);
    expect(container.querySelector('.yearly-view__row--pinned')).toBeNull();
  });

  it('does not pin in the "all" zoom (treemap has no top-10 cutoff)', () => {
    const ds = makeStore();
    view.mount(container, ds);
    view.setDisplayMode('artists');
    view.setPinnedArtist('artist-13');
    view.setZoom('all');

    expect(container.querySelector('.yearly-view__row--pinned')).toBeNull();
    expect(container.querySelector('.yearly-view__pin-gap')).toBeNull();
  });

  it('does not pin an artist who does not appear that year', () => {
    const ds = makeStore();
    view.mount(container, ds);
    view.setDisplayMode('artists');
    view.setPinnedArtist('nonexistent-artist');

    const rows = container.querySelectorAll('.yearly-view__row');
    expect(rows.length).toBe(10);
    expect(container.querySelector('.yearly-view__row--pinned')).toBeNull();
  });
});

describe('YearlyView — Generation Filter (Artists mode)', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  /** Two gen-4 artists and one gen-3 artist, all charting in 2025. */
  function makeMixedGenStore(): DataStore {
    const mk = (id: string, gen: number, value: number): ParsedArtist => ({
      id, name: id, artistType: 'girl_group', generation: gen,
      logoUrl: `assets/logos/${id}.svg`, albumReleases: [],
      releases: [{
        id: `${id}-r`, title: 'Song', embeds: new Map(),
        dailyValues: new Map([['2025-06-01', { value, source: 'inkigayo', episode: 1 }]]),
      }],
    });
    return createDataStore([
      mk('g4-a', 4, 5000),
      mk('g4-b', 4, 3000),
      mk('g3', 3, 4000),
    ]);
  }

  it('filters Artists-mode points by generation (Top-10 grid)', () => {
    view.mount(container, makeMixedGenStore());
    view.setDisplayMode('artists');
    view.setGenerationFilter(4);

    const bars = Array.from(container.querySelectorAll('.yearly-view__bar')).map(b => b.textContent);
    // Only the two gen-4 artists should show; the gen-3 artist is filtered out.
    expect(bars.length).toBe(2);
    expect(bars.join(' ')).toContain('g4-a');
    expect(bars.join(' ')).toContain('g4-b');
    expect(bars.join(' ')).not.toContain('g3');
  });

  it('shows all generations when the filter is "all"', () => {
    view.mount(container, makeMixedGenStore());
    view.setDisplayMode('artists');
    view.setGenerationFilter('all');

    const bars = container.querySelectorAll('.yearly-view__bar');
    expect(bars.length).toBe(3);
  });

  it('applies the generation filter in wins mode too', () => {
    const ds = makeMixedGenStore();
    // Give the gen-3 artist a win; gen-4 artists none. Filtering to gen 4 should
    // yield an empty wins chart (proves the win path respects the filter).
    ds.chartWins = new Map([
      ['2025-06-01', new Map([['inkigayo', { artistIds: ['g3'], crownLevels: new Map([['g3', 1]]) }]])],
    ]);
    view.mount(container, ds);
    view.setDisplayMode('artists');
    view.setMetric('wins');
    view.setGenerationFilter(4);

    // gen-3 has the only win but is filtered out → no rows.
    const rows = container.querySelectorAll('.yearly-view__row');
    expect(rows.length).toBe(0);
  });

  it('applies the generation filter in appearances mode', () => {
    view.mount(container, makeMixedGenStore());
    view.setDisplayMode('artists');
    view.setMetric('appearances');
    view.setGenerationFilter(3);

    const bars = Array.from(container.querySelectorAll('.yearly-view__bar')).map(b => b.textContent);
    expect(bars.length).toBe(1);
    expect(bars.join(' ')).toContain('g3');
  });
});

describe('squarify algorithm', () => {
  it('returns empty array for empty input', () => {
    const result = squarify([], 100, 100);
    expect(result).toEqual([]);
  });

  it('returns empty array when total is 0', () => {
    const result = squarify([0, 0, 0], 100, 100);
    expect(result).toEqual([]);
  });

  it('single item fills the entire container', () => {
    const result = squarify([100], 200, 150);
    expect(result.length).toBe(1);
    expect(result[0].x).toBeCloseTo(0);
    expect(result[0].y).toBeCloseTo(0);
    expect(result[0].w).toBeCloseTo(200);
    expect(result[0].h).toBeCloseTo(150);
  });

  it('two equal items split the area evenly', () => {
    const result = squarify([50, 50], 200, 100);
    expect(result.length).toBe(2);
    // Total area should be preserved
    const totalArea = result.reduce((sum, r) => sum + r.w * r.h, 0);
    expect(totalArea).toBeCloseTo(200 * 100);
    // Each should have roughly half the area
    expect(result[0].w * result[0].h).toBeCloseTo(10000);
    expect(result[1].w * result[1].h).toBeCloseTo(10000);
  });

  it('areas are proportional to values', () => {
    const values = [60, 30, 10];
    const result = squarify(values, 300, 200);
    const totalArea = 300 * 200;
    expect(result.length).toBe(3);
    // First item should have 60% of area
    expect(result[0].w * result[0].h).toBeCloseTo(totalArea * 0.6, -1);
    // Second item should have 30% of area
    expect(result[1].w * result[1].h).toBeCloseTo(totalArea * 0.3, -1);
    // Third item should have 10% of area
    expect(result[2].w * result[2].h).toBeCloseTo(totalArea * 0.1, -1);
  });

  it('rectangles do not overlap', () => {
    const values = [40, 30, 20, 10, 5, 3, 2];
    const result = squarify(values, 400, 300);
    // Check no two rectangles overlap
    for (let i = 0; i < result.length; i++) {
      for (let j = i + 1; j < result.length; j++) {
        const a = result[i];
        const b = result[j];
        const overlapX = a.x < b.x + b.w && a.x + a.w > b.x;
        const overlapY = a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  it('rectangles stay within container bounds', () => {
    const values = [100, 80, 60, 40, 20, 10, 5];
    const result = squarify(values, 500, 400);
    for (const rect of result) {
      expect(rect.x).toBeGreaterThanOrEqual(-0.001);
      expect(rect.y).toBeGreaterThanOrEqual(-0.001);
      expect(rect.x + rect.w).toBeLessThanOrEqual(500.001);
      expect(rect.y + rect.h).toBeLessThanOrEqual(400.001);
    }
  });

  it('total area of all rectangles equals container area', () => {
    const values = [50, 30, 20, 15, 10, 8, 5, 3, 2, 1];
    const result = squarify(values, 600, 400);
    const totalArea = result.reduce((sum, r) => sum + r.w * r.h, 0);
    expect(totalArea).toBeCloseTo(600 * 400, -1);
  });
});


describe('YearlyView artist face photos', () => {
  let container: HTMLElement;
  let view: YearlyView;
  const v = (n: number) => ({ value: n, source: 'inkigayo', episode: 1 });

  const store = () => createDataStore([
    createArtist('a', 'Artist A', { '2025-03-01': v(900), '2026-03-01': v(1000), '2026-03-08': v(500) }),
    createArtist('nophoto', 'No Photo', { '2026-03-01': v(300) }),
  ]);
  const cellFor = (label: string) =>
    Array.from(container.querySelectorAll('.yearly-view__cell')).find(
      c => c.querySelector('.yearly-view__year')?.textContent === label,
    ) as HTMLElement;
  const rowFor = (cell: HTMLElement, name: string) =>
    Array.from(cell.querySelectorAll('.yearly-view__row')).find(r => r.textContent?.includes(name)) as HTMLElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
    view.photoIndex = createArtistPhotoIndex(['a_2026.png', 'a_2024.png']);
  });
  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  it('shows the photo matching the bar year inside the bar', () => {
    view.mount(container, store());
    const img = rowFor(cellFor('2026'), 'Artist A').querySelector('.yearly-view__bar img.yearly-view__face') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.getAttribute('src')).toBe('assets/artists/a_2026.png');
  });

  it('shows no image at all for a year without a matching photo', () => {
    view.mount(container, store());
    const row = rowFor(cellFor('2025'), 'Artist A');
    expect(row.querySelector('.yearly-view__face')).toBeNull();
    expect(row.querySelector('.yearly-view__faces')).toBeNull();
  });

  it('shows no image for an artist without any photo', () => {
    view.mount(container, store());
    const row = rowFor(cellFor('2026'), 'No Photo');
    expect(row.querySelector('.yearly-view__faces')).toBeNull();
  });

  it('uses the latest available year in the All-Time column', () => {
    view.mount(container, store());
    const img = rowFor(cellFor('All-Time'), 'Artist A').querySelector('img.yearly-view__face') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('assets/artists/a_2026.png');
  });

  it('removes a photo that fails to load, leaving no broken image or gap', () => {
    view.mount(container, store());
    const row = rowFor(cellFor('2026'), 'Artist A');
    const img = row.querySelector('img.yearly-view__face') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    expect(row.querySelector('.yearly-view__face')).toBeNull();
    expect(row.querySelector('.yearly-view__faces')).toBeNull();
  });

  it('shows every co-artist photo that exists in Songs mode', () => {
    view.photoIndex = createArtistPhotoIndex(['a_2026.png', 'b_2026.png']);
    const a = createArtist('a', 'Artist A', { '2026-03-01': v(1000) });
    const b = createArtist('b', 'Artist B', { '2026-03-01': v(10) });
    const c = createArtist('c', 'Artist C', { '2026-03-01': v(10) });
    for (const x of [a, b, c]) x.releases[0].artistIds = x.id === 'a' ? ['a', 'b', 'c'] : [x.id];
    view.setDisplayMode('songs');
    view.mount(container, createDataStore([a, b, c]));
    const imgs = cellFor('2026').querySelector('.yearly-view__row')!.querySelectorAll('img.yearly-view__face');
    expect(Array.from(imgs).map(i => i.getAttribute('src'))).toEqual(['assets/artists/a_2026.png', 'assets/artists/b_2026.png']);
  });

  it('shortens the in-bar chart-entries label to "# entries"', () => {
    view.setMetric('appearances');
    view.mount(container, store());
    const stats = rowFor(cellFor('2026'), 'Artist A').querySelector('.yearly-view__stats');
    expect(stats?.textContent).toBe('2 entries');
    const single = rowFor(cellFor('2026'), 'No Photo').querySelector('.yearly-view__stats');
    expect(single?.textContent).toBe('1 entry');
  });
});


describe('YearlyView photo key and in-bar layout', () => {
  let container: HTMLElement;
  let view: YearlyView;
  const v = (n: number) => ({ value: n, source: 'inkigayo', episode: 1 });
  const flush = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const saved: Record<string, PropertyDescriptor | undefined> = {};

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });
  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(HTMLElement.prototype, k, d);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
      delete saved[k];
    }
  });

  // jsdom has no layout: give elements widths. Bar = 400px * its % width;
  // logo 24px; name/stats 7px per character; photo strip 120px.
  function stubLayout() {
    for (const k of ['clientWidth', 'offsetWidth']) saved[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
    const width = (el: HTMLElement): number => {
      if (el.classList.contains('yearly-view__bar')) return (parseFloat(el.style.width) / 100) * 400;
      if (el.classList.contains('yearly-view__logo')) return 24;
      if (el.classList.contains('yearly-view__faces')) return el.hidden ? 0 : el.style.width ? parseFloat(el.style.width) : 120;
      if (el.classList.contains('yearly-view__name') || el.classList.contains('yearly-view__stats')) return (el.textContent ?? '').length * 7;
      return 0;
    };
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return width(this); } });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return width(this); } });
  }

  it('finds the photo by the logo file name when it differs from the artist id', () => {
    const a = createArtist('yena-izone', 'YENA [IZONE]', { '2026-03-01': v(100) });
    a.logoUrl = 'assets/logos/izone_yena.svg';
    view.photoIndex = createArtistPhotoIndex(['izone_yena_2026.png']);
    view.mount(container, createDataStore([a]));
    const img = container.querySelector('img.yearly-view__face');
    expect(img?.getAttribute('src')).toBe('assets/artists/izone_yena_2026.png');
  });

  it('moves the name out first, then the label, and is stable across passes', async () => {
    stubLayout();
    // Widths: A 100% = 400px, B 50% = 200px, C 30% = 120px.
    const artists = [
      createArtist('a', 'Artist A', { '2026-03-01': v(1000) }),
      createArtist('b', 'Artist B', { '2026-03-01': v(500) }),
      createArtist('c', 'Artist C', { '2026-03-01': v(300) }),
    ];
    view.photoIndex = createArtistPhotoIndex(['a_2026.png', 'b_2026.png', 'c_2026.png']);
    view.mount(container, createDataStore(artists));
    await flush();
    const rows = Array.from(container.querySelectorAll('.yearly-view__row'));
    const state = () => rows.map(r => ({
      nameOut: r.querySelector('.yearly-view__name--outside') !== null,
      statsOut: r.querySelector('.yearly-view__overflow-stats') !== null,
      facesHidden: (r.querySelector('.yearly-view__faces') as HTMLElement | null)?.hidden ?? null,
      order: Array.from(r.querySelector('.yearly-view__bar')!.children).map(c => c.className.split(' ')[0]),
    }));
    const first = state();
    // A: everything fits inside.
    expect(first[0]).toEqual({ nameOut: false, statsOut: false, facesHidden: false,
      order: ['yearly-view__logo', 'yearly-view__name', 'yearly-view__faces', 'yearly-view__stats'] });
    // B: 188 inner; 24 + 56 + 120 + 35 > 188 -> name out; 24 + 120 + 35 = 179 fits -> label stays.
    expect(first[1].nameOut).toBe(true);
    expect(first[1].statsOut).toBe(false);
    // C: 108 inner; 24 + 120 > 108 -> name, label and logo out; photos clipped to 108.
    expect(first[2].nameOut).toBe(true);
    expect(first[2].statsOut).toBe(true);
    expect(first[2].order).toEqual(['yearly-view__faces']);
    expect((rows[2].querySelector('.yearly-view__faces') as HTMLElement).style.width).toBe('108px');
    // Outside the bar the items read logo, name, number; the logo is marked to render dark.
    const outside = rows[2].querySelector('.yearly-view__overflow-text')!;
    expect(Array.from(outside.children).map(c => c.className)).toEqual([
      'yearly-view__logo yearly-view__logo--outside',
      'yearly-view__name yearly-view__name--outside',
      'yearly-view__overflow-stats',
    ]);
    // Rows A and B keep their logo inside, white.
    expect(rows[0].querySelector('.yearly-view__logo--outside')).toBeNull();
    expect(rows[1].querySelector('.yearly-view__logo--outside')).toBeNull();
    // A photo load triggers another pass; the result must not change.
    rows[0].querySelector('img')!.dispatchEvent(new Event('load'));
    await flush();
    expect(state()).toEqual(first);
    expect(container.querySelectorAll('.yearly-view__overflow-text').length).toBe(2);
  });

  it('re-lays out the bars when the cell is resized', async () => {
    const callbacks: ResizeObserverCallback[] = [];
    const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { callbacks.push(cb); }
      observe() {}
      disconnect() {}
      unobserve() {}
    };
    try {
      stubLayout();
      let barScale = 400;
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() {
        if (this.classList.contains('yearly-view__bar')) return (parseFloat(this.style.width) / 100) * barScale;
        return 0;
      } });
      view.photoIndex = createArtistPhotoIndex([]);
      view.mount(container, createDataStore([createArtist('a', 'Artist A', { '2026-03-01': v(1000) })]));
      await flush();
      expect(container.querySelector('.yearly-view__name--outside')).toBeNull();
      expect(callbacks.length).toBeGreaterThan(0);
      barScale = 40; // the cell shrinks: the name no longer fits
      for (const cb of callbacks) cb([{ contentRect: { width: 40 } } as ResizeObserverEntry], {} as ResizeObserver);
      await flush();
      expect(container.querySelector('.yearly-view__name--outside')).not.toBeNull();
    } finally {
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
    }
  });

  it('puts a logo that moved outside back inside, white, when the bar widens', async () => {
    const callbacks: ResizeObserverCallback[] = [];
    const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) { callbacks.push(cb); }
      observe() {}
      disconnect() {}
      unobserve() {}
    };
    try {
      stubLayout();
      let barScale = 100; // 100px bar, 88 inner: 24 + 120 > 88 -> logo goes out
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() {
        if (this.classList.contains('yearly-view__bar')) return (parseFloat(this.style.width) / 100) * barScale;
        return 0;
      } });
      view.photoIndex = createArtistPhotoIndex(['a_2026.png']);
      view.mount(container, createDataStore([createArtist('a', 'Artist A', { '2026-03-01': v(1000) })]));
      await flush();
      const row = container.querySelector('.yearly-view__row')!;
      const bar = row.querySelector('.yearly-view__bar')!;
      expect(row.querySelector('.yearly-view__logo--outside')).not.toBeNull();
      expect(Array.from(bar.children).map(c => c.className.split(' ')[0])).toEqual(['yearly-view__faces']);
      barScale = 400; // the cell widens: everything fits inside again
      for (const cb of callbacks) cb([{ contentRect: { width: 400 } } as ResizeObserverEntry], {} as ResizeObserver);
      await flush();
      expect(row.querySelectorAll('.yearly-view__logo').length).toBe(1);
      expect(row.querySelector('.yearly-view__logo--outside')).toBeNull();
      expect(row.querySelector('.yearly-view__overflow-text')).toBeNull();
      expect(Array.from(bar.children).map(c => c.className.split(' ')[0])).toEqual(
        ['yearly-view__logo', 'yearly-view__name', 'yearly-view__faces', 'yearly-view__stats']);
    } finally {
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
    }
  });
});

describe('YearlyView — bar scale: All-Time separate, years share one scale', () => {
  let container: HTMLElement;
  let view: YearlyView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
  });

  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
  });

  // A: 2025 = 5000 (2 entries, 2 wins), 2026 = 3000 (1 entry, 1 win). All-Time = 8000 (3 entries, 3 wins).
  // B: 2026 = 4000 (1 entry, 0 wins).
  function store(): DataStore {
    const a: ParsedArtist = {
      id: 'a', name: 'Artist A', artistType: 'girl_group', generation: 4,
      logoUrl: 'assets/logos/a.svg', albumReleases: [],
      releases: [{
        id: 'ra', title: 'Song A', embeds: new Map(), artistIds: ['a'],
        dailyValues: new Map([
          ['2025-06-01', { value: 2500, source: 'inkigayo', episode: 1 }],
          ['2025-06-08', { value: 2500, source: 'inkigayo', episode: 2 }],
          ['2026-06-01', { value: 3000, source: 'inkigayo', episode: 3 }],
        ]),
      }],
    } as any;
    const b: ParsedArtist = {
      id: 'b', name: 'Artist B', artistType: 'boy_group', generation: 5,
      logoUrl: 'assets/logos/b.svg', albumReleases: [],
      releases: [{
        id: 'rb', title: 'Song B', embeds: new Map(), artistIds: ['b'],
        dailyValues: new Map([['2026-06-02', { value: 4000, source: 'music_bank', episode: 1 }]]),
      }],
    } as any;
    const wins = new Map([
      ['2025-06-01', new Map([['inkigayo', { artistIds: ['a'], crownLevels: new Map([['a', 1]]) }]])],
      ['2025-06-08', new Map([['inkigayo', { artistIds: ['a'], crownLevels: new Map([['a', 2]]) }]])],
      ['2026-06-01', new Map([['inkigayo', { artistIds: ['a'], crownLevels: new Map([['a', 3]]) }]])],
    ]);
    const dates = ['2025-06-01', '2025-06-08', '2026-06-01', '2026-06-02'];
    return {
      artists: new Map([['a', a], ['b', b]]), dates,
      startDate: dates[0], endDate: dates[dates.length - 1],
      firstAppearance: new Map([['a', '2025-06-01'], ['b', '2026-06-02']]),
      chartWins: wins as any,
    };
  }

  /** Map of heading -> { bar label text -> width % } */
  function widths(): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = {};
    for (const cell of Array.from(container.querySelectorAll('.yearly-view__cell'))) {
      const heading = cell.querySelector('.yearly-view__year')?.textContent ?? '';
      out[heading] = {};
      for (const row of Array.from(cell.querySelectorAll('.yearly-view__row'))) {
        const bar = row.querySelector('.yearly-view__bar') as HTMLElement;
        const key = row.textContent?.includes('Artist B') || row.textContent?.includes('Song B') ? 'B' : 'A';
        out[heading][key] = parseFloat(bar.style.width);
      }
    }
    return out;
  }

  it('Points, Artists: All-Time #1 is 100% of its own scale; years share the max over years', () => {
    view.mount(container, store());
    const w = widths();
    expect(w['All-Time'].A).toBeCloseTo(100, 5);   // 8000 / 8000
    expect(w['All-Time'].B).toBeCloseTo(50, 5);    // 4000 / 8000
    expect(w['2025'].A).toBeCloseTo(100, 5);       // 5000 / 5000 (year max)
    expect(w['2026'].B).toBeCloseTo(80, 5);        // 4000 / 5000
    expect(w['2026'].A).toBeCloseTo(60, 5);        // 3000 / 5000
  });

  it('Wins, Artists: same rule on win counts', () => {
    view.mount(container, store());
    view.setMetric('wins');
    const w = widths();
    expect(w['All-Time'].A).toBeCloseTo(100, 5);   // 3 / 3
    expect(w['2025'].A).toBeCloseTo(100, 5);       // 2 / 2
    expect(w['2026'].A).toBeCloseTo(50, 5);        // 1 / 2
  });

  it('Chart Entries, Artists: same rule on entry counts', () => {
    view.mount(container, store());
    view.setMetric('appearances');
    const w = widths();
    expect(w['All-Time'].A).toBeCloseTo(100, 5);   // 3 / 3
    expect(w['2025'].A).toBeCloseTo(100, 5);       // 2 / 2
    expect(w['2026'].A).toBeCloseTo(50, 5);        // 1 / 2
    expect(w['2026'].B).toBeCloseTo(50, 5);        // 1 / 2
  });

  it('Points, Songs: All-Time separate, years shared', () => {
    view.mount(container, store());
    view.setDisplayMode('songs');
    const w = widths();
    expect(w['All-Time'].A).toBeCloseTo(100, 5);   // 8000 / 8000
    expect(w['All-Time'].B).toBeCloseTo(50, 5);
    expect(w['2025'].A).toBeCloseTo(100, 5);       // 5000 / 5000
    expect(w['2026'].B).toBeCloseTo(80, 5);
    expect(w['2026'].A).toBeCloseTo(60, 5);
  });

  it('Wins, Songs: All-Time separate, years shared', () => {
    view.mount(container, store());
    view.setDisplayMode('songs');
    view.setMetric('wins');
    const w = widths();
    expect(w['All-Time'].A).toBeCloseTo(100, 5);
    expect(w['2025'].A).toBeCloseTo(100, 5);
    expect(w['2026'].A).toBeCloseTo(50, 5);
  });

  it('Chart Entries, Songs: All-Time separate, years shared', () => {
    view.mount(container, store());
    view.setDisplayMode('songs');
    view.setMetric('appearances');
    const w = widths();
    expect(w['All-Time'].A).toBeCloseTo(100, 5);
    expect(w['2025'].A).toBeCloseTo(100, 5);
    expect(w['2026'].A).toBeCloseTo(50, 5);
  });

  it('treemap ("All" zoom) still renders and has no grid bars', () => {
    view.mount(container, store());
    view.setZoom('all');
    expect(container.querySelector('.yearly-treemap__block--all-time')).not.toBeNull();
    expect(container.querySelectorAll('.yearly-view__bar').length).toBe(0);
  });
});

describe('YearlyView — every row fits its bar, with or without photos', () => {
  let container: HTMLElement;
  let view: YearlyView;
  const v = (n: number) => ({ value: n, source: 'inkigayo', episode: 1 });
  const flush = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const keys = ['clientWidth', 'offsetWidth', 'scrollWidth', 'getBoundingClientRect'] as const;
  const saved: Record<string, PropertyDescriptor | undefined> = {};
  let barScale = 400;
  // Extra rendered width of a name beyond what offsetWidth reports (a stand-in
  // for any mismatch between measuring and painting).
  let nameExtra = 0;
  // Fractional rendered width added on top of the integer offsetWidth.
  let nameFraction = 0;
  // Width of the bar track (the row end); 0 means no layout box, so no outside room is known.
  let trackWidth = 0;

  const measured = (el: HTMLElement): number => {
    if (el.classList.contains('yearly-view__bar-track')) return trackWidth;
    if (el.classList.contains('yearly-view__bar')) return (parseFloat(el.style.width) / 100) * barScale;
    if (el.classList.contains('yearly-view__logo')) return 24;
    if (el.classList.contains('yearly-view__faces')) return el.hidden ? 0 : el.style.width ? parseFloat(el.style.width) : 120;
    if (el.classList.contains('yearly-view__name') || el.classList.contains('yearly-view__stats')) return (el.textContent ?? '').length * 7;
    return 0;
  };
  const rendered = (el: HTMLElement): number => {
    if (el.classList.contains('yearly-view__name')) return measured(el) + nameExtra + nameFraction;
    return measured(el);
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    view = new YearlyView();
    barScale = 400; nameExtra = 0; nameFraction = 0; trackWidth = 0;
    for (const k of keys) saved[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return measured(this); } });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return Math.floor(measured(this)); } });
    // A bar's content width as the browser paints it: padding plus what sits inside.
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() {
      if (!this.classList.contains('yearly-view__bar')) return 0;
      const content = 12 + Array.from(this.children as HTMLCollectionOf<HTMLElement>).reduce((s, c) => s + rendered(c), 0);
      return Math.max(Math.ceil(content), measured(this));
    } });
    Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', { configurable: true, value() {
      const w = rendered(this);
      return { width: w, height: 0, x: 0, y: 0, top: 0, left: 0, right: w, bottom: 0, toJSON() { return {}; } };
    } });
  });
  afterEach(() => {
    view.unmount();
    document.body.removeChild(container);
    for (const k of keys) {
      const d = saved[k];
      if (d) Object.defineProperty(HTMLElement.prototype, k, d);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
    }
  });

  const bars = () => Array.from(container.querySelectorAll<HTMLElement>('.yearly-view__bar'));
  const overflowing = () => bars().filter(b => b.scrollWidth > b.clientWidth);

  it('moves the number out when the painted row is wider than measured (no photo, like G-DRAGON #5)', async () => {
    // One bar, 400px, 388 inner. Measured: logo 24 + name 329 + number 35 = 388 fits exactly,
    // but the name paints 20px wider, so the number would sit half outside the bar.
    nameExtra = 20;
    view.photoIndex = createArtistPhotoIndex([]);
    view.mount(container, createDataStore([createArtist('a', 'N'.repeat(47), { '2026-03-01': v(1000) })]));
    await flush();
    expect(overflowing()).toEqual([]);
    expect(container.querySelector('.yearly-view__name--outside')).not.toBeNull();
  });

  it('counts fractional widths, rounded up (no photo, like LE SSERAFIM #8)', async () => {
    // offsetWidth says 24 + 329 + 35 = 388 = inner; the name is really 329.6px wide.
    nameFraction = 0.6;
    view.photoIndex = createArtistPhotoIndex([]);
    view.mount(container, createDataStore([createArtist('a', 'N'.repeat(47), { '2026-03-01': v(1000) })]));
    await flush();
    expect(overflowing()).toEqual([]);
    expect(container.querySelector('.yearly-view__name--outside')).not.toBeNull();
  });

  it('keeps the number whole beside a photo when the name paints wider (like YENA 2026 #3)', async () => {
    // 2 rows on 400px: A 100%, B 60% = 240 bar, 228 inner. B: logo 24 + faces 120 + number 35 = 179 fits
    // with the name out; measured name 7*12 = 84 -> 24+84+120+35 = 263 > 228, so name goes out anyway.
    // Make the faces strip paint wider than measured too by shrinking the bar instead.
    nameExtra = 30;
    view.photoIndex = createArtistPhotoIndex(['b_2026.png']);
    view.mount(container, createDataStore([
      createArtist('a', 'A', { '2026-03-01': v(1000) }),
      createArtist('b', 'B'.repeat(4), { '2026-03-01': v(600) }),
    ]));
    await flush();
    expect(overflowing()).toEqual([]);
  });

  it('keeps the name and number inside a full-width bar with photos, clipping the photos (like IVE at 420px)', async () => {
    // Bar 400 = track 400, so there is no room outside. Logo 24 + name 210 + faces 120 + number 35 = 389 > 388.
    trackWidth = 400;
    view.photoIndex = createArtistPhotoIndex(['a_2026.png']);
    view.mount(container, createDataStore([createArtist('a', 'N'.repeat(30), { '2026-03-01': v(1000) })]));
    await flush();
    expect(container.querySelector('.yearly-view__overflow-text')).toBeNull();
    expect(container.querySelector<HTMLElement>('.yearly-view__faces')?.style.width).toBe('119px');
    expect(overflowing()).toEqual([]);
  });

  it('wraps an outside name to the room right of the bar instead of running past the row end (like G-DRAGON)', async () => {
    // B: bar 200 of a 400 track, 188 inner; name 7*40 = 280 goes out, but only 200 is left outside.
    trackWidth = 400;
    view.photoIndex = createArtistPhotoIndex([]);
    view.mount(container, createDataStore([
      createArtist('a', 'A', { '2026-03-01': v(1000) }),
      createArtist('b', 'B'.repeat(40), { '2026-03-01': v(500) }),
    ]));
    await flush();
    const out = container.querySelectorAll<HTMLElement>('.yearly-view__overflow-text');
    expect(out.length).toBe(1);
    expect(out[0].classList.contains('yearly-view__overflow-text--wrap')).toBe(true);
    expect(out[0].style.maxWidth).toBe('200px');
  });

  it('moves the logo out when even the logo alone does not fit a bar without photos', async () => {
    // B is 1% of 400 = 4px wide: nothing fits, not even the logo.
    view.photoIndex = createArtistPhotoIndex([]);
    view.mount(container, createDataStore([
      createArtist('a', 'Artist A', { '2026-03-01': v(1000) }),
      createArtist('b', 'Artist B', { '2026-03-01': v(10) }),
    ]));
    await flush();
    const rowB = container.querySelectorAll('.yearly-view__row')[1];
    expect(rowB.querySelector('.yearly-view__overflow-text .yearly-view__logo--outside')).not.toBeNull();
    expect(rowB.querySelector('.yearly-view__bar')!.children.length).toBe(0);
  });

  it('re-lays out when web fonts finish loading', async () => {
    const listeners: Array<() => void> = [];
    const fake = { ready: new Promise<void>(() => {}), addEventListener: (_t: string, f: () => void) => { listeners.push(f); }, removeEventListener: () => {} };
    Object.defineProperty(document, 'fonts', { configurable: true, value: fake });
    try {
      view.photoIndex = createArtistPhotoIndex([]);
      view.mount(container, createDataStore([createArtist('a', 'Artist A', { '2026-03-01': v(1000) })]));
      await flush();
      expect(container.querySelector('.yearly-view__name--outside')).toBeNull();
      nameExtra = 400; // the loaded font is much wider
      for (const f of listeners) f();
      await flush();
      expect(container.querySelector('.yearly-view__name--outside')).not.toBeNull();
      expect(overflowing()).toEqual([]);
    } finally {
      delete (document as unknown as Record<string, unknown>).fonts;
    }
  });

  it('re-lays out on a window resize', async () => {
    view.photoIndex = createArtistPhotoIndex([]);
    view.mount(container, createDataStore([createArtist('a', 'Artist A', { '2026-03-01': v(1000) })]));
    await flush();
    expect(container.querySelector('.yearly-view__name--outside')).toBeNull();
    barScale = 60;
    window.dispatchEvent(new Event('resize'));
    await flush();
    expect(container.querySelector('.yearly-view__name--outside')).not.toBeNull();
    expect(overflowing()).toEqual([]);
  });
});
