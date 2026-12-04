import { describe, it, expect, vi } from 'vitest';

const { tables, deletedRpc } = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  deletedRpc: {} as Record<string, Array<Record<string, unknown>>>,
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    // Live reads only: RLS hides soft-deleted classes and shows from a direct select.
    from: (table: string) => ({
      select: () => ({
        in: (_col: string, ids: string[]) =>
          Promise.resolve({
            data: (tables[table] ?? []).filter(
              r => ids.includes(r.id as string) && !(table !== 'trials' && r.deleted_at)
            ),
            error: null,
          }),
      }),
    }),
    rpc: (fn: string) => Promise.resolve({ data: deletedRpc[fn] ?? [], error: null }),
  },
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  fetchAndMap,
  mapClass,
  mapClub,
  mapDog,
  mapEntry,
  mapPerson,
  mapShow,
  mapTrial,
} from '../deletedEntityMappers';
import { matchesDeletedSearch } from '../deletedEntitySearch';

function seed() {
  tables.clubs = [
    { id: 'club-1', name: 'Rocky Mountain K9' },
    { id: 'club-2', name: 'Front Range Scent' },
  ];
  tables.shows = [{ id: 'show-1', name: 'Fall Classic', club_id: 'club-1', deleted_at: null }];
  tables.trials = [
    { id: 'trial-1', name: 'Saturday', show_id: 'show-1', deleted_at: null },
    { id: 'trial-2', name: 'Sunday', show_id: 'show-2', deleted_at: '2026-11-01' },
  ];
  tables.classes = [];
  // show-2 and its class are soft-deleted, so only the admin RPCs return them.
  deletedRpc.get_deleted_shows = [
    { id: 'show-2', name: 'Winter Open', club_id: 'club-2', deleted_at: '2026-11-01' },
  ];
  deletedRpc.get_deleted_classes = [
    { id: 'class-9', name: 'Buried Master', trial_id: 'trial-2', deleted_at: '2026-11-01' },
  ];
}

const deletedClass = (id: string, trial_id: string) => ({
  id,
  name: 'Buried Master',
  trial_id,
  deleted_at: '2026-11-02',
  deleted_by: null,
});

describe('deleted class and entry rows say where they came from', () => {
  it('tells same-named classes in different shows apart by club, show and trial', async () => {
    seed();
    const rows = await fetchAndMap(
      async () => ({
        data: [deletedClass('c-a', 'trial-1'), deletedClass('c-b', 'trial-2')],
        error: null,
      }),
      mapClass
    );
    expect(rows[0]?.context).toBe('Club: Rocky Mountain K9 · Show: Fall Classic · Trial: Saturday');
    // trial-2 and show-2 are deleted themselves; the label still resolves.
    expect(rows[1]?.context).toBe('Club: Front Range Scent · Show: Winter Open · Trial: Sunday');
  });

  it('names class, show and club on an entry whose class and show are deleted', async () => {
    seed();
    const rows = await fetchAndMap(
      async () => ({
        data: [
          {
            id: 'e-1',
            class_id: 'class-9',
            trial_id: 'trial-2',
            show_id: 'show-2',
            class: null,
            dog: { call_name: 'Cooper' },
            deleted_at: '2026-11-02',
            deleted_by: null,
          },
        ],
        error: null,
      }),
      mapEntry
    );
    expect(rows[0]?.name).toBe('Cooper → Buried Master');
    expect(rows[0]?.name).not.toContain('Unknown Class');
    expect(rows[0]?.context).toBe('Club: Front Range Scent · Show: Winter Open · Trial: Sunday');
  });

  it('finds the place through the class when an entry has no trial or show id', async () => {
    seed();
    const rows = await fetchAndMap(
      async () => ({
        data: [
          {
            id: 'e-2',
            class_id: 'class-9',
            trial_id: null,
            show_id: null,
            class: null,
            dog: { call_name: 'Scout' },
            deleted_at: '2026-11-02',
            deleted_by: null,
          },
        ],
        error: null,
      }),
      mapEntry
    );
    expect(rows[0]?.context).toBe('Club: Front Range Scent · Show: Winter Open · Trial: Sunday');
  });

  it('finds classes and entries by show or club name', async () => {
    seed();
    const classes = await fetchAndMap(
      async () => ({
        data: [deletedClass('c-a', 'trial-1'), deletedClass('c-b', 'trial-2')],
        error: null,
      }),
      mapClass
    );
    expect(classes.filter(c => matchesDeletedSearch(c, 'winter open')).map(c => c.id)).toEqual([
      'c-b',
    ]);
    expect(classes.filter(c => matchesDeletedSearch(c, 'rocky mountain')).map(c => c.id)).toEqual([
      'c-a',
    ]);

    const entries = await fetchAndMap(
      async () => ({
        data: [{ id: 'e-1', class_id: 'class-9', trial_id: 'trial-2', show_id: 'show-2', dog: {} }],
        error: null,
      }),
      mapEntry
    );
    expect(matchesDeletedSearch(entries[0]!, 'front range')).toBe(true);
    expect(matchesDeletedSearch(entries[0]!, 'winter open')).toBe(true);
    expect(matchesDeletedSearch(entries[0]!, 'fall classic')).toBe(false);
  });
});

describe('deleted show, trial, dog, person and club rows carry searchable context', () => {
  it('names the club and date on a show, and search finds it by club', async () => {
    seed();
    const shows = await fetchAndMap(
      async () => ({
        data: [
          { id: 'show-1', name: 'Spring Fling', club_id: 'club-1', start_date: '2026-10-31' },
          { id: 'show-2', name: 'Spring Fling', club_id: 'club-2', start_date: '2026-11-07' },
        ],
        error: null,
      }),
      mapShow
    );
    expect(shows[0]?.context).toBe('Rocky Mountain K9 · Oct 31, 2026');
    expect(shows[1]?.context).toBe('Front Range Scent · Nov 7, 2026');
    expect(shows.filter(s => matchesDeletedSearch(s, 'front range')).map(s => s.id)).toEqual([
      'show-2',
    ]);
  });

  it('names the show on a trial, and search finds it by show', async () => {
    seed();
    const trials = await fetchAndMap(
      async () => ({
        data: [
          { id: 't-1', name: 'Saturday', show_id: 'show-1', show: { name: 'Fall Classic' } },
          // A trial whose show is deleted comes back from the direct join with show: null.
          { id: 't-2', name: 'Saturday', show_id: 'show-2', show: null },
        ],
        error: null,
      }),
      mapTrial
    );
    expect(trials[0]?.context).toBe('Show: Fall Classic');
    expect(trials.filter(t => matchesDeletedSearch(t, 'fall classic')).map(t => t.id)).toEqual([
      't-1',
    ]);
    expect(trials[1]?.context).toBe('Club: Front Range Scent · Show: Winter Open');
    expect(trials.filter(t => matchesDeletedSearch(t, 'winter open')).map(t => t.id)).toEqual([
      't-2',
    ]);
  });

  it('gives a dog its breed, a person their email and a club its name, all searchable', async () => {
    seed();
    const [dog] = await fetchAndMap(
      async () => ({ data: [{ id: 'd-1', name: 'Cooper', breed: 'Beagle' }], error: null }),
      mapDog
    );
    expect(dog?.context).toBe('Beagle');
    expect(matchesDeletedSearch(dog!, 'beagle')).toBe(true);

    const [person] = await fetchAndMap(
      async () => ({
        data: [{ id: 'p-1', first_name: 'Ada', last_name: 'Lee', email: 'ada@example.com' }],
        error: null,
      }),
      mapPerson
    );
    expect(person?.context).toBe('ada@example.com');
    expect(matchesDeletedSearch(person!, 'example.com')).toBe(true);

    const [club] = await fetchAndMap(
      async () => ({ data: [{ id: 'club-1', name: 'Rocky Mountain K9' }], error: null }),
      mapClub
    );
    expect(club?.name).toBe('Rocky Mountain K9');
    expect(matchesDeletedSearch(club!, 'rocky')).toBe(true);
  });
});
