import { describe, expect, it } from 'vitest';
import { buildShowArmbandMaps } from '@/features/_shared/entryArmband';
import type { ReplicatedEntry } from '@/services/replication';
import {
  buildStaffDogs,
  filterStaffDogs,
  formatDogCount,
  sortStaffDogs,
  type StaffDogClassInfo,
} from './staffDogIndex';

function classInfo(
  name: string,
  id: string,
  resultsReleasedAt: string | null,
  judgeSignedOffAt: string | null
): [string, StaffDogClassInfo] {
  return [
    id,
    { className: name, classIds: [id], resultsReleasedAt, judgeSignedOffAt, trialLabel: 'Day 1' },
  ];
}

const classes = new Map<string, StaffDogClassInfo>([
  classInfo('Novice A', 'c1', null, null),
  classInfo('Open B', 'c2', '2030-01-01', null),
  classInfo('Excellent A', 'c3', '2030-01-01', '2030-01-01'),
]);

function entry(over: Partial<ReplicatedEntry> & { id: string }): ReplicatedEntry {
  return { classId: 'c1', ...over } as ReplicatedEntry;
}

const entries = [
  entry({
    id: 'e1',
    dogId: 'd1',
    armband: '12',
    dogCallName: 'Zip',
    dogBreed: 'Beagle',
    handler: 'Amy Ng',
  }),
  entry({
    id: 'e2',
    dogId: 'd1',
    armband: '12',
    classId: 'c2',
    dogCallName: 'Zip',
    dogBreed: 'Beagle',
    handler: 'Amy Ng',
    checkInStatus: 'checked-in',
  }),
  entry({
    id: 'e3',
    dogId: 'd2',
    armband: '3',
    dogCallName: 'Bo',
    dogBreed: 'Border Collie',
    handler: 'Zed Roe',
  }),
  entry({ id: 'e4', dogId: 'd3', dogCallName: 'Moss', dogBreed: 'Lab', handler: 'Cy Park' }),
  entry({
    id: 'e5',
    dogId: 'd4',
    armband: '40',
    dogCallName: 'Gone',
    deletedAt: '2030-01-01',
  } as Partial<ReplicatedEntry> & { id: string }),
  entry({ id: 'e6', dogId: 'd5', armband: '41', dogCallName: 'Pulled', checkInStatus: 'pulled' }),
];
const EMPTY_MAPS = buildShowArmbandMaps([]);
const dogs = buildStaffDogs(entries, classes, EMPTY_MAPS);
const none = new Set<number>();

describe('buildStaffDogs', () => {
  it('groups one row per dog across classes and drops deleted entries', () => {
    expect(dogs.map(d => d.key).sort()).toEqual(['d1', 'd2', 'd3']);
    expect(dogs.find(d => d.key === 'd1')?.entries.map(e => e.className)).toEqual([
      'Novice A',
      'Open B',
    ]);
  });
});

describe('buildStaffDogs element time', () => {
  it('carries the UKC element time through, and null when the run has none', () => {
    const built = buildStaffDogs(
      [
        entry({
          id: 'u1',
          dogId: 'u',
          dogCallName: 'Ukc',
          isScored: true,
          element_time_seconds: 30.1,
        }),
        entry({
          id: 'u2',
          dogId: 'v',
          dogCallName: 'Akc',
          isScored: true,
          search_time_seconds: 40,
        }),
      ],
      classes,
      EMPTY_MAPS
    );
    expect(built.find(d => d.key === 'u')?.entries[0]?.elementTime).toBe('30.1');
    expect(built.find(d => d.key === 'v')?.entries[0]?.elementTime).toBeNull();
  });
});

describe('buildStaffDogs eligibility and armbands', () => {
  it('leaves entries the dog is not expected to run off the dog page, but lists a moved one', () => {
    const rows = ['withdrawn', 'scratched', 'not_accepted', 'absent', 'moved', 'confirmed'].map(
      entryStatus =>
        entry({
          id: `m-${entryStatus}`,
          dogId: 'dm',
          checkInStatus: 'checked-in',
          entryStatus,
        } as Partial<ReplicatedEntry> & { id: string })
    );
    const built = buildStaffDogs(rows, classes, EMPTY_MAPS);
    expect(built[0]?.entries.map(e => e.entryId)).toEqual(['m-moved', 'm-confirmed']);
    expect(built[0]?.entries[0]?.isMoved).toBe(true);
  });

  it('gives a pulled-then-moved dog the word Moved, and a running dog none', () => {
    const built = buildStaffDogs(
      [
        entry({ id: 'p1', dogId: 'dw', checkInStatus: 'pulled', entryStatus: 'moved' }),
        entry({ id: 'p3', dogId: 'dw', checkInStatus: 'checked-in', entryStatus: 'confirmed' }),
      ] as (Partial<ReplicatedEntry> & { id: string })[],
      classes,
      EMPTY_MAPS
    );
    expect(built[0]?.entries.map(e => e.notRunningWord)).toEqual(['Moved', null]);
  });

  it('fills the dog armband from a later entry when the first has none', () => {
    const built = buildStaffDogs(
      [
        entry({ id: 'a1', dogId: 'dn', dogCallName: 'Neo' }),
        entry({ id: 'a2', dogId: 'dn', armband: '9', classId: 'c2' }),
      ],
      classes,
      EMPTY_MAPS
    );
    expect(built[0]?.armband).toBe('9');
  });

  it('keeps a suffixed armband as issued so it can be favorited and sorts beside its number (MYK9-2820)', () => {
    const built = buildStaffDogs(
      [
        entry({ id: 'b1', dogId: 'da', armband: '12A', dogCallName: 'Late' }),
        entry({ id: 'b2', dogId: 'db', armband: '13', dogCallName: 'Next' }),
        entry({ id: 'b3', dogId: 'dc', armband: '12', dogCallName: 'First' }),
      ],
      classes,
      EMPTY_MAPS
    );
    expect(built.find(d => d.dogName === 'Late')?.armband).toBe('12A');
    expect(sortStaffDogs(built, 'armband').map(d => d.armband)).toEqual(['12', '12A', '13']);
    expect(
      filterStaffDogs(built, {
        tab: 'favorites',
        query: '',
        favoriteArmbands: new Set(['12A']),
      }).map(d => d.dogName)
    ).toEqual(['Late']);
  });

  it('resolves a missing armband from the show assignment table', () => {
    const maps = buildShowArmbandMaps([{ armbandNumber: '77', dogId: 'dz' }]);
    const built = buildStaffDogs(
      [entry({ id: 'ez', dogId: 'dz', dogCallName: 'Neo' })],
      classes,
      maps
    );
    expect(built[0]?.armband).toBe('77');
  });
});

describe('filterStaffDogs', () => {
  it('searches dog, breed and handler case-insensitively', () => {
    const find = (query: string) =>
      filterStaffDogs(dogs, { tab: 'all', query, favoriteArmbands: none }).map(d => d.dogName);
    expect(find('zip')).toEqual(['Zip']);
    expect(find('COLLIE')).toEqual(['Bo']);
    expect(find('park')).toEqual(['Moss']);
    expect(find('nothing')).toEqual([]);
  });

  it('favorites tab keeps only favorited armbands', () => {
    const shown = filterStaffDogs(dogs, {
      tab: 'favorites',
      query: '',
      favoriteArmbands: new Set(['3']),
    });
    expect(shown.map(d => d.dogName)).toEqual(['Bo']);
  });
});

describe('sortStaffDogs', () => {
  const names = (sort: Parameters<typeof sortStaffDogs>[1]) =>
    sortStaffDogs(dogs, sort).map(d => d.dogName);
  it('sorts by armband numerically with unassigned last', () => {
    expect(names('armband')).toEqual(['Bo', 'Zip', 'Moss']);
  });
  it('sorts by dog and by handler', () => {
    expect(names('dog')).toEqual(['Bo', 'Moss', 'Zip']);
    expect(names('handler')).toEqual(['Zip', 'Moss', 'Bo']);
  });
});

// MYK9-2709: a result is preliminary until the class is posted AND the judge initials.
it('marks a result final only once the class is posted and initialled', () => {
  const rows = ['c1', 'c2', 'c3'].map(classId =>
    entry({ id: `f-${classId}`, dogId: 'df', armband: '7', classId })
  );
  const [dog] = buildStaffDogs(rows, classes, EMPTY_MAPS);
  expect(dog!.entries.map(e => [e.classId, e.resultsFinal])).toEqual([
    ['c1', false],
    ['c2', false],
    ['c3', true],
  ]);
});

it('formats the count', () => {
  expect(formatDogCount(2, 10)).toBe('2 of 10 dogs');
  expect(formatDogCount(1, 1)).toBe('1 of 1 dog');
});
