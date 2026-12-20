import { createDatabaseError } from '@/services/database/databaseError';
import { UNSYNCED_UNREADABLE_MESSAGE } from '@/services/database/_shared/replication-fallback';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import type { ReplicatedDog } from '@/services/replication/ReplicatedDogsTable';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import type { ReplicatedShow } from '@/services/replication/ReplicatedShowsTable';
import type { ReplicatedTrial } from '@/services/replication/ReplicatedTrialsTable';

// ---------------------------------------------------------------------------
// Mock the replication singletons using vi.hoisted so the variables are
// available when vi.mock factories execute (vi.mock is hoisted above const).
// ---------------------------------------------------------------------------

const { mockEntriesTable, mockDogsTable, mockClassesTable, mockShowsTable, mockTrialsTable } =
  vi.hoisted(() => ({
    mockEntriesTable: {
      getAll: vi.fn(),
      get getAllOrThrow() {
        return this.getAll;
      },
      getEntriesByShow: vi.fn(),
      getEntriesByClass: vi.fn(),
      getEntryById: vi.fn(),
      // Every show here has completed a scoped sync (MYK9-746).
      getCurrentAuthUserId: async () => 'user-test',
      getSyncMetadata: vi
        .fn()
        .mockResolvedValue({ tableName: 'entries', totalRows: 1, syncedByAuthUserId: 'user-test' }),
    },
    mockDogsTable: {
      getAllDogs: vi.fn(),
      getDogById: vi.fn(),
      getAll: vi.fn(),
      get getAllOrThrow() {
        return this.getAll;
      },
    },
    mockClassesTable: {
      getAll: vi.fn(),
      get getAllOrThrow() {
        return this.getAll;
      },
      getClassById: vi.fn(),
      getClassesByTrial: vi.fn(),
    },
    mockShowsTable: {
      getAllShows: vi.fn(),
      getShowById: vi.fn(),
      getAll: vi.fn(),
      get getAllOrThrow() {
        return this.getAll;
      },
    },
    mockTrialsTable: {
      getTrialsByShow: vi.fn(),
      getAll: vi.fn(),
      get getAllOrThrow() {
        return this.getAll;
      },
    },
  }));

vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: mockEntriesTable,
}));

vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: mockDogsTable,
}));

vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: mockClassesTable,
}));

vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: mockShowsTable,
}));

vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: mockTrialsTable,
}));

const { mockArmbandsGetByShow } = vi.hoisted(() => ({
  mockArmbandsGetByShow: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: { getByShow: mockArmbandsGetByShow },
}));

// Captured rows returned by the cascade-aware authenticated view
// (view_authenticated_entry_results). Since MYK9-536 getUserEntries ALWAYS
// prefers this view — it applies the per-field visibility cascade the
// replication store cannot, and it is the only source scoped to the whole
// account rather than to one show. The replica is the offline fallback, and
// (because an empty view may not contradict a populated snapshot) the source
// of record whenever the view comes back empty.
const { mockViewRows, mockViewOrFilters, mockOwnedDogRows } = vi.hoisted(() => ({
  mockViewRows: { current: [] as Record<string, unknown>[] },
  mockViewOrFilters: { current: [] as string[] },
  mockOwnedDogRows: { current: [] as string[] },
}));

// Mock supabase client (for fetchMissingArmbands and the
// view_authenticated_entry_results read in postgrestGetUserEntries).
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    // MYK9-3261: the owned-dog function behind the My Entries prefilter.
    rpc: () => ({
      limit: () => ({
        abortSignal: () =>
          Promise.resolve({
            data: mockOwnedDogRows.current.map(dog_id => ({ person_id: 'user-1', dog_id })),
            error: null,
          }),
      }),
    }),
    from: (table: string) => {
      if (table === 'view_authenticated_entry_results') {
        // `.abortSignal()` sits between the orders and `.range()` since
        // MYK9-536 bounded the paged view read.
        const eq = (column: string, value: unknown) => ({
          order: () => ({
            order: () => ({
              abortSignal: () => {
                // MYK9-3261: the own-entry prefilter is a pushdown hint; is_own_entry stays the
                // exact filter, so the mock records the hint and still filters on the column.
                const page = {
                  range: () =>
                    Promise.resolve({
                      data: mockViewRows.current.filter(row => row[column] === value),
                      error: null,
                    }),
                  or: (expression: string) => {
                    mockViewOrFilters.current.push(expression);
                    return page;
                  },
                };
                return page;
              },
            }),
          }),
        });
        return {
          select: () => ({
            // Mirrors the server-side own-entry scope: getUserEntries filters
            // the view with .eq('is_own_entry', true), so manageable-not-own
            // rows are excluded at the source. The optional .is() remains for
            // callers that still apply a live-row filter, but My Entries does
            // not use it because the view retains own tombstones.
            is: () => ({ eq }),
            eq,
          }),
        };
      }
      return {
        select: () => ({
          in: () => ({
            in: () => Promise.resolve({ data: [], error: null }),
            // The enrollment enrichment read, now deadline-bounded.
            abortSignal: () => Promise.resolve({ data: [], error: null }),
          }),
          eq: () => ({
            single: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      };
    },
  },
  logQuery: vi.fn(),
  createDatabaseError,
}));

// Now import the functions under test
import {
  getAllEntries,
  getEntryById,
  getEntriesByShow,
  getEntriesByShowForFinancials,
  getEntriesByShowFromReplication,
  getEntriesByTrial,
  getEntriesByClass,
  getEntriesByDog,
  getEntriesByStatus,
  getUserEntries,
  searchEntries,
  canModifyEntry,
} from '@/services/database/entries';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

function makeEntry(overrides: Partial<ReplicatedEntry> = {}): ReplicatedEntry {
  return {
    id: 'entry-1',
    classId: 'class-1',
    showId: 'show-1',
    dogId: 'dog-1',
    handlerId: 'handler-1',
    armband: '101',
    handler: 'Jane Smith',
    entryStatus: 'confirmed',
    jumpHeight: '20"',
    entryFee: 30,
    paymentStatus: 'paid',
    runOrder: 1,
    specialRequests: null,
    submittedAt: '2026-04-01T00:00:00Z',
    updated_at: '2026-04-01T00:00:00Z',
    ...overrides,
  };
}

function makeDog(overrides: Partial<ReplicatedDog> = {}): ReplicatedDog {
  return {
    id: 'dog-1',
    name: 'Max Registered Name',
    callName: 'Max',
    breed: 'Golden Retriever',
    ownerId: 'owner-1',
    ...overrides,
  };
}

function makeClass(overrides: Partial<ReplicatedClass> = {}): ReplicatedClass {
  return {
    id: 'class-1',
    trialId: 'trial-1',
    name: 'Novice A',
    entryFee: 30,
    maxEntries: 50,
    ...overrides,
  };
}

function makeShow(overrides: Partial<ReplicatedShow> = {}): ReplicatedShow {
  return {
    id: 'show-1',
    name: 'Spring Championship',
    organization: 'AKC',
    startDate: '2026-05-01',
    endDate: '2026-05-02',
    location: 'Portland, OR',
    status: 'published',
    entryCloseDate: '2026-04-25',
    ...overrides,
  };
}

function makeTrial(overrides: Partial<ReplicatedTrial> = {}): ReplicatedTrial {
  return {
    id: 'trial-1',
    showId: 'show-1',
    name: 'Trial 1',
    date: '2026-05-01',
    trialNumber: '1',
    status: 'upcoming',
    trialType: 'Scent Work',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Helpers to set up default mocks for list queries
// ---------------------------------------------------------------------------

function setupListMocks(
  entries: ReplicatedEntry[] = [makeEntry()],
  dogs: ReplicatedDog[] = [makeDog()],
  classes: ReplicatedClass[] = [makeClass()],
  shows: ReplicatedShow[] = [makeShow()],
  trials: ReplicatedTrial[] = [makeTrial()]
) {
  mockEntriesTable.getAll.mockResolvedValue(entries);
  mockEntriesTable.getEntriesByShow.mockResolvedValue(entries);
  mockEntriesTable.getEntriesByClass.mockResolvedValue(entries);
  mockDogsTable.getAllDogs.mockResolvedValue(dogs);
  mockDogsTable.getAll.mockResolvedValue(dogs);
  mockClassesTable.getAll.mockResolvedValue(classes);
  mockClassesTable.getClassesByTrial.mockResolvedValue(classes);
  mockShowsTable.getAllShows.mockResolvedValue(shows);
  mockShowsTable.getAll.mockResolvedValue(shows);
  mockTrialsTable.getTrialsByShow.mockResolvedValue(trials);
  mockTrialsTable.getAll.mockResolvedValue(trials);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('entryQueries (replication)', () => {
  afterEach(() => {
    // The view-failure tests spy on supabase.from for the whole test (the owned-dog lookup runs
    // first, so a one-shot spy would be spent on it); put the real one back.
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockViewRows.current = [];
    mockViewOrFilters.current = [];
    mockOwnedDogRows.current = ['dog-owned-1'];
  });

  // -----------------------------------------------------------------------
  // getAllEntries
  // -----------------------------------------------------------------------
  describe('getAllEntries', () => {
    it('returns correct snake_case shape with joined data', async () => {
      setupListMocks();

      const result = await getAllEntries();

      expect(result.error).toBeNull();
      expect(result.data).toHaveLength(1);

      const row = result.data[0] as Record<string, unknown>;
      expect(row.id).toBe('entry-1');
      expect(row.class_id).toBe('class-1');
      expect(row.show_id).toBe('show-1');
      expect(row.dog_id).toBe('dog-1');
      expect(row.handler_id).toBe('handler-1');
      expect(row.armband).toBe('101');
      expect(row.entry_status).toBe('confirmed');
      expect(row.entry_fee).toBe(30);
      expect(row.payment_status).toBe('paid');
      expect(row.deleted_at).toBeNull();

      // Dog sub-object
      const dog = row.dog as Record<string, unknown>;
      expect(dog.id).toBe('dog-1');
      expect(dog.name).toBe('Max Registered Name');
      expect(dog.call_name).toBe('Max');
      expect(dog.breed).toBe('Golden Retriever');

      // Class sub-object
      const cls = row.class as Record<string, unknown>;
      expect(cls.id).toBe('class-1');
      expect(cls.name).toBe('Novice A');
      expect(cls.entry_fee).toBe(30);

      // Show sub-object
      const show = row.show as Record<string, unknown>;
      expect(show.id).toBe('show-1');
      expect(show.name).toBe('Spring Championship');
      expect(show.start_date).toBe('2026-05-01');
    });

    it('returns empty array when no entries exist', async () => {
      setupListMocks([], [], [], [], []);

      const result = await getAllEntries();

      expect(result.error).toBeNull();
      expect(result.data).toEqual([]);
    });

    it('orders replicated entries by created_at descending', async () => {
      const entries = [
        makeEntry({ id: 'oldest', submittedAt: '2026-04-01T00:00:00Z' }),
        makeEntry({ id: 'newest', submittedAt: '2026-04-03T00:00:00Z' }),
        makeEntry({ id: 'middle', submittedAt: '2026-04-02T00:00:00Z' }),
      ] as ReplicatedEntry[];
      setupListMocks(entries);

      const result = await getAllEntries();

      expect(result.data.map(row => (row as Record<string, unknown>).id)).toEqual([
        'newest',
        'middle',
        'oldest',
      ]);
      expect(entries.map(entry => entry.id)).toEqual(['oldest', 'newest', 'middle']);
    });

    it('sets dog/class/show to null when IDs are missing', async () => {
      setupListMocks([makeEntry({ dogId: undefined, classId: undefined, showId: undefined })]);

      const result = await getAllEntries();
      const row = result.data[0] as Record<string, unknown>;
      expect(row.dog).toBeNull();
      expect(row.class).toBeNull();
      expect(row.show).toBeNull();
    });
  });

  // -----------------------------------------------------------------------
  // getEntryById
  // -----------------------------------------------------------------------
  describe('getEntryById', () => {
    it('returns correct snake_case shape with joined data', async () => {
      mockEntriesTable.getEntryById.mockResolvedValue(makeEntry());
      mockDogsTable.getDogById.mockResolvedValue(makeDog());
      mockClassesTable.getClassById.mockResolvedValue(makeClass());
      mockShowsTable.getShowById.mockResolvedValue(makeShow());

      const result = await getEntryById('entry-1');

      expect(result.error).toBeNull();
      const row = result.data as Record<string, unknown>;
      expect(row.id).toBe('entry-1');
      expect((row.dog as Record<string, unknown>).id).toBe('dog-1');
      expect((row.class as Record<string, unknown>).id).toBe('class-1');
      expect((row.show as Record<string, unknown>).id).toBe('show-1');
    });

    it('returns { data: null, error: null } for missing records', async () => {
      mockEntriesTable.getEntryById.mockResolvedValue(null);

      const result = await getEntryById('non-existent');

      expect(result.data).toBeNull();
      expect(result.error).toBeNull();
    });
  });

  // -----------------------------------------------------------------------
  // getEntriesByShow
  // -----------------------------------------------------------------------
  describe('getEntriesByShow', () => {
    it('returns entries with dog and class joins', async () => {
      setupListMocks();

      const result = await getEntriesByShow('show-1');

      expect(result.error).toBeNull();
      expect(result.data).toHaveLength(1);

      const row = result.data[0] as Record<string, unknown>;
      expect(row.dog).toBeDefined();
      expect(row.class).toBeDefined();
      // getEntriesByShow does NOT join show (it's implicit from the filter)
      expect(row.show).toBeUndefined();
    });

    it('returns empty array when no entries for show', async () => {
      mockEntriesTable.getEntriesByShow.mockResolvedValue([]);
      mockDogsTable.getAllDogs.mockResolvedValue([]);
      mockClassesTable.getAll.mockResolvedValue([]);

      const result = await getEntriesByShow('show-999');

      expect(result.data).toEqual([]);
      expect(result.error).toBeNull();
    });

    it('orders replicated show entries by created_at descending', async () => {
      const entries = [
        makeEntry({ id: 'first-created', submittedAt: '2026-04-01T00:00:00Z' }),
        makeEntry({ id: 'last-created', submittedAt: '2026-04-05T00:00:00Z' }),
      ] as ReplicatedEntry[];
      setupListMocks(entries);
      mockEntriesTable.getEntriesByShow.mockResolvedValue(entries);

      const result = await getEntriesByShow('show-1');

      expect(result.data.map(row => (row as Record<string, unknown>).id)).toEqual([
        'last-created',
        'first-created',
      ]);
    });
  });

  // -----------------------------------------------------------------------
  // getEntriesByShowForFinancials
  // -----------------------------------------------------------------------
  describe('getEntriesByShowForFinancials', () => {
    it('returns entries with dog, class, and trial joins', async () => {
      setupListMocks();

      const result = await getEntriesByShowForFinancials('show-1');

      expect(result.error).toBeNull();
      expect(result.data).toHaveLength(1);

      const row = result.data[0] as Record<string, unknown>;
      expect(row.dog).toBeDefined();
      expect(row.class).toBeDefined();
      // Trial should be attached via class's trialId
      expect(row.trial).toBeDefined();
      const trial = row.trial as Record<string, unknown>;
      expect(trial.id).toBe('trial-1');
      expect(trial.name).toBe('Trial 1');
    });
  });

  // -----------------------------------------------------------------------
  // getEntriesByTrial
  // -----------------------------------------------------------------------
  describe('getEntriesByTrial', () => {
    it('filters entries by trial classes (inner join behavior)', async () => {
      const entries = [
        makeEntry({ id: 'e1', classId: 'class-1' }),
        makeEntry({ id: 'e2', classId: 'class-other' }),
      ];
      const classes = [makeClass({ id: 'class-1', trialId: 'trial-1' })];
      setupListMocks(entries, [makeDog()], classes);
      mockClassesTable.getClassesByTrial.mockResolvedValue(classes);

      const result = await getEntriesByTrial('trial-1');

      expect(result.error).toBeNull();
      // Only entry with class-1 should be included (class-other is not in trial)
      expect(result.data).toHaveLength(1);
      expect((result.data[0] as Record<string, unknown>).id).toBe('e1');
    });

    it('orders replicated trial entries by created_at descending after class filtering', async () => {
      const entries = [
        makeEntry({ id: 'older', classId: 'class-1', submittedAt: '2026-04-01T00:00:00Z' }),
        makeEntry({ id: 'newer', classId: 'class-1', submittedAt: '2026-04-02T00:00:00Z' }),
      ] as ReplicatedEntry[];
      const classes = [makeClass({ id: 'class-1', trialId: 'trial-1' })];
      setupListMocks(entries, [makeDog()], classes);
      mockClassesTable.getClassesByTrial.mockResolvedValue(classes);

      const result = await getEntriesByTrial('trial-1');

      expect(result.data.map(row => (row as Record<string, unknown>).id)).toEqual([
        'newer',
        'older',
      ]);
    });

    it('returns empty when no classes match trial', async () => {
      setupListMocks([makeEntry()]);
      mockClassesTable.getClassesByTrial.mockResolvedValue([]);

      const result = await getEntriesByTrial('trial-999');

      expect(result.data).toEqual([]);
    });
  });

  // -----------------------------------------------------------------------
  // getEntriesByClass
  // -----------------------------------------------------------------------
  describe('getEntriesByClass', () => {
    it('sorts by run_order ascending with nulls last', async () => {
      const entries = [
        makeEntry({ id: 'e-null', runOrder: undefined }),
        makeEntry({ id: 'e-3', runOrder: 3 }),
        makeEntry({ id: 'e-1', runOrder: 1 }),
      ];
      setupListMocks(entries);
      mockEntriesTable.getEntriesByClass.mockResolvedValue(entries);

      const result = await getEntriesByClass('class-1');

      expect(result.data).toHaveLength(3);
      expect((result.data[0] as Record<string, unknown>).id).toBe('e-1');
      expect((result.data[1] as Record<string, unknown>).id).toBe('e-3');
      expect((result.data[2] as Record<string, unknown>).id).toBe('e-null');
    });

    it('includes dog sub-object', async () => {
      setupListMocks();

      const result = await getEntriesByClass('class-1');

      const row = result.data[0] as Record<string, unknown>;
      expect(row.dog).toBeDefined();
      expect((row.dog as Record<string, unknown>).id).toBe('dog-1');
    });
  });

  // MYK9-2103: a sheet printed from the class read and one fingerprinted from the show read
  // must show the same armband, including one whose `entries.armband` copy has not synced.
  describe('armband backfill from the replicated armbands table', () => {
    beforeEach(() => {
      mockArmbandsGetByShow.mockResolvedValue([
        { id: 'a1', showId: 'show-1', dogId: 'dog-1', armbandNumber: '207' },
      ]);
    });

    it.each([
      { name: 'getEntriesByClass', read: () => getEntriesByClass('class-1') },
      {
        name: 'getEntriesByShowFromReplication',
        read: () => getEntriesByShowFromReplication('show-1'),
      },
      { name: 'getEntriesByTrial', read: () => getEntriesByTrial('trial-1') },
    ])('$name fills a blank armband', async ({ read }) => {
      const entries = [makeEntry({ armband: undefined })];
      const classes = [makeClass({ id: 'class-1', trialId: 'trial-1' })];
      setupListMocks(entries, [makeDog()], classes);
      mockClassesTable.getClassesByTrial.mockResolvedValue(classes);

      const result = await read();

      expect((result.data[0] as Record<string, unknown>).armband).toBe('207');
    });

    it('leaves a present armband alone', async () => {
      setupListMocks([makeEntry({ armband: '12A' })]);

      const result = await getEntriesByShowFromReplication('show-1');

      expect((result.data[0] as Record<string, unknown>).armband).toBe('12A');
    });
  });

  // -----------------------------------------------------------------------
  // getEntriesByDog
  // -----------------------------------------------------------------------
  describe('getEntriesByDog', () => {
    it('filters entries by dogId and includes class/show', async () => {
      const entries = [
        makeEntry({ id: 'e1', dogId: 'dog-1' }),
        makeEntry({ id: 'e2', dogId: 'dog-other' }),
      ];
      setupListMocks(entries);

      const result = await getEntriesByDog('dog-1');

      expect(result.data).toHaveLength(1);
      const row = result.data[0] as Record<string, unknown>;
      expect(row.id).toBe('e1');
      expect(row.class).toBeDefined();
      expect(row.show).toBeDefined();
    });

    it('returns empty when dog has no entries', async () => {
      setupListMocks([]);

      const result = await getEntriesByDog('dog-999');

      expect(result.data).toEqual([]);
    });
  });

  // -----------------------------------------------------------------------
  // getEntriesByStatus
  // -----------------------------------------------------------------------
  describe('getEntriesByStatus', () => {
    it('filters by entryStatus', async () => {
      const entries = [
        makeEntry({ id: 'e-confirmed', entryStatus: 'confirmed' }),
        makeEntry({ id: 'e-draft', entryStatus: 'draft' }),
      ];
      setupListMocks(entries);

      const result = await getEntriesByStatus('confirmed');

      expect(result.data).toHaveLength(1);
      expect((result.data[0] as Record<string, unknown>).id).toBe('e-confirmed');
    });

    it('returns empty when no entries match status', async () => {
      setupListMocks([makeEntry({ entryStatus: 'confirmed' })]);

      const result = await getEntriesByStatus('withdrawn');

      expect(result.data).toEqual([]);
    });
  });

  // -----------------------------------------------------------------------
  // getUserEntries
  // -----------------------------------------------------------------------
  describe('getUserEntries', () => {
    // These three are the ONLY coverage of own-entry scoping on the replica
    // fallback (`search.ts`: `e.handlerId === userId || ownedDogIds.has(e.dogId)`).
    // Online, that filter never runs — the view scopes ownership in SQL with
    // `.eq('is_own_entry', true)`. So each one makes the view read FAIL, which
    // is the only state in which the client-side filter is what protects the
    // exhibitor from seeing rows that are not theirs.
    async function failTheViewRead() {
      const client = await import('@/services/database/supabaseClient');
      const realFrom = client.supabase.from.bind(client.supabase);
      // Only the view read fails; the owned-dog lookup before it (MYK9-3261) still answers.
      vi.spyOn(client.supabase, 'from').mockImplementation(((table: string) => {
        if (table === 'view_authenticated_entry_results') throw new Error('view unreachable');
        return realFrom(table);
      }) as typeof client.supabase.from);
    }

    it('filters the replica fallback by handlerId', async () => {
      const entries = [
        makeEntry({ id: 'e1', handlerId: 'user-1' }),
        makeEntry({ id: 'e2', handlerId: 'user-other' }),
      ];
      setupListMocks(entries);
      await failTheViewRead();

      const result = await getUserEntries('user-1');

      expect(result.data).toHaveLength(1);
      expect((result.data[0] as Record<string, unknown>).id).toBe('e1');
    });

    it('includes replica-fallback entries for dogs owned by the user when handlerId differs', async () => {
      const entries = [
        makeEntry({ id: 'e1', dogId: 'dog-owned', handlerId: 'handler-other' }),
        makeEntry({ id: 'e2', dogId: 'dog-other', handlerId: 'handler-other' }),
      ];
      const dogs = [
        makeDog({ id: 'dog-owned', ownerId: 'user-1' }),
        makeDog({ id: 'dog-other', ownerId: 'user-other' }),
      ];
      setupListMocks(entries, dogs);
      await failTheViewRead();

      const result = await getUserEntries('user-1');

      expect(result.data).toHaveLength(1);
      expect((result.data[0] as Record<string, unknown>).id).toBe('e1');
    });

    // The negative case the two above cannot make: a row that is neither
    // handled by this person NOR on a dog they own must not reach My Entries
    // through the fallback, even though the local snapshot holds it (the
    // replica is populated per SHOW, so it legitimately contains every
    // exhibitor's entries for any show this device has visited).
    it("excludes another exhibitor's row from the replica fallback", async () => {
      const entries = [
        makeEntry({ id: 'mine', dogId: 'dog-owned', handlerId: 'user-1' }),
        makeEntry({ id: 'theirs', dogId: 'dog-theirs', handlerId: 'handler-other' }),
      ];
      const dogs = [
        makeDog({ id: 'dog-owned', ownerId: 'user-1' }),
        makeDog({ id: 'dog-theirs', ownerId: 'user-other' }),
      ];
      setupListMocks(entries, dogs);
      await failTheViewRead();

      const result = await getUserEntries('user-1');

      const ids = (result.data as Array<Record<string, unknown>>).map(row => row.id);
      expect(ids).toEqual(['mine']);
      expect(ids).not.toContain('theirs');
    });

    it('returns empty when user has no entries', async () => {
      setupListMocks([]);

      const result = await getUserEntries('user-999');

      expect(result.data).toEqual([]);
    });

    it('does NOT leak raw scored columns from the replication store for an unreleased scored entry', async () => {
      // Replicated entry carries raw scored values (synced without the cascade).
      const entries = [
        makeEntry({
          id: 'scored-1',
          handlerId: 'user-1',
          isScored: true,
          resultStatus: 'qualified',
          finalPlacement: '1',
          searchTimeSeconds: 33.7,
          totalFaults: 0,
        }),
      ];
      setupListMocks(entries);
      // Simulate the view being unreachable (offline / RLS) so we exercise the
      // replication fallback rows — those must have the scored fields nulled.
      mockViewRows.current = [];
      const view = await import('@/services/database/supabaseClient');
      const realFrom = view.supabase.from.bind(view.supabase);
      // Only the view read fails; the owned-dog lookup before it (MYK9-3261) still answers.
      vi.spyOn(view.supabase, 'from').mockImplementation(((table: string) => {
        if (table === 'view_authenticated_entry_results') throw new Error('view unreachable');
        return realFrom(table);
      }) as typeof view.supabase.from);

      const result = await getUserEntries('user-1');

      expect(result.data).toHaveLength(1);
      const row = result.data[0] as Record<string, unknown>;
      // The leak: these must NOT carry the raw replicated values.
      expect(row.final_placement).toBeNull();
      expect(row.result_status).toBeNull();
      expect(row.search_time_seconds).toBeNull();
      expect(row.total_faults).toBeNull();
      // Identity still works offline.
      expect(row.id).toBe('scored-1');
      expect(row.is_scored).toBe(true);
    });

    it('surfaces the cascade-released placement the replica must withhold', async () => {
      const entries = [
        makeEntry({
          id: 'scored-1',
          handlerId: 'user-1',
          isScored: true,
          finalPlacement: '1',
        }),
      ];
      setupListMocks(entries);
      // The view applies the cascade. For a RELEASED class it returns the real
      // placement; getUserEntries must surface the view's value, not the raw
      // replicated one.
      mockViewRows.current = [
        {
          id: 'scored-1',
          final_placement: 1,
          result_status: 'qualified',
          is_scored: true,
          is_own_entry: true,
        },
      ];

      const result = await getUserEntries('user-1');

      const row = result.data[0] as Record<string, unknown>;
      expect(row.final_placement).toBe(1);
      expect(row.result_status).toBe('qualified');
    });

    // MYK9-536 inverted this. `/my-entries` is a cross-show route and the
    // entries replica only ever syncs per show, so a snapshot that merely
    // LOOKS complete — every relation hydrated, nothing scored — is exactly the
    // shape that hid a class added to an already-synced enrollment. Scored or
    // not, the authoritative view wins while it is reachable.
    it('prefers the authoritative view over an unscored replica row', async () => {
      const entries = [makeEntry({ id: 'stale-replica-1', handlerId: 'user-1', isScored: false })];
      setupListMocks(entries);
      mockViewRows.current = [
        { id: 'stale-replica-1', is_own_entry: true },
        // The row the replica has never seen: added after that show last synced.
        { id: 'added-after-last-sync', is_own_entry: true },
      ];

      const result = await getUserEntries('user-1');

      expect((result.data as Array<Record<string, unknown>>).map(row => row.id)).toEqual([
        'stale-replica-1',
        'added-after-last-sync',
      ]);
      // MYK9-3261: the read narrows to the caller's own entries before the view builds its rows.
      expect(mockViewOrFilters.current[0]).toBe('handler_id.eq.user-1,dog_id.in.(dog-owned-1)');
    });

    it('falls back to the replica when the view read fails', async () => {
      const entries = [makeEntry({ id: 'unscored-1', handlerId: 'user-1', isScored: false })];
      setupListMocks(entries);
      mockViewRows.current = [];
      const client = await import('@/services/database/supabaseClient');
      const realFrom = client.supabase.from.bind(client.supabase);
      // Only the view read fails; the owned-dog lookup before it (MYK9-3261) still answers.
      vi.spyOn(client.supabase, 'from').mockImplementation(((table: string) => {
        if (table === 'view_authenticated_entry_results') throw new Error('view unreachable');
        return realFrom(table);
      }) as typeof client.supabase.from);

      const result = await getUserEntries('user-1');

      const row = result.data[0] as Record<string, unknown>;
      expect(row.id).toBe('unscored-1');
    });

    it('scopes the view result to own entries (no manageable show entries leak into My Entries)', async () => {
      // A secretary/admin: one own scored entry, so getUserEntries prefers the
      // cascade-aware view. That view returns can_manage OR is_own_entry rows,
      // so it also surfaces OTHER people's entries in shows the user manages —
      // those must NOT appear in My Entries.
      const entries = [
        makeEntry({
          id: 'own-1',
          handlerId: 'user-1',
          isScored: true,
          finalPlacement: '1',
        }),
      ];
      setupListMocks(entries);
      mockViewRows.current = [
        {
          id: 'own-1',
          final_placement: 1,
          result_status: 'qualified',
          is_scored: true,
          is_own_entry: true,
        },
        // Manageable-but-not-own row the view returns for a show manager — the
        // .eq('is_own_entry', true) filter must exclude it from My Entries.
        {
          id: 'managed-other-1',
          final_placement: 2,
          result_status: 'qualified',
          is_scored: true,
          is_own_entry: false,
        },
      ];

      const result = await getUserEntries('user-1');

      const ids = (result.data as Array<Record<string, unknown>>).map(r => r.id);
      expect(ids).toContain('own-1');
      expect(ids).not.toContain('managed-other-1');
      expect(result.data).toHaveLength(1);
    });
  });

  // -----------------------------------------------------------------------
  // searchEntries
  // -----------------------------------------------------------------------
  // MYK9-774: the real tables answer [] from getAll() on a failed device read
  // and throw from getAllOrThrow(). These tests model exactly that, so a caller
  // that goes back to getAll() would read the failure as "no entries".
  describe('a failed device read', () => {
    function failDeviceRead(table: { getAll: ReturnType<typeof vi.fn> }): () => void {
      const original = Object.getOwnPropertyDescriptor(table, 'getAllOrThrow');
      table.getAll.mockResolvedValue([]);
      Object.defineProperty(table, 'getAllOrThrow', {
        configurable: true,
        value: vi.fn().mockRejectedValue(
          Object.assign(new Error("This device couldn't read its saved show data."), {
            name: 'ReplicaReadError',
          })
        ),
      });
      return () => {
        if (original) Object.defineProperty(table, 'getAllOrThrow', original);
      };
    }

    it('My Entries offline reports an error, not an empty list', async () => {
      setupListMocks([]);
      const restore = failDeviceRead(mockEntriesTable);
      const client = await import('@/services/database/supabaseClient');
      const fromSpy = vi.spyOn(client.supabase, 'from').mockImplementation(() => {
        throw new TypeError('Failed to fetch');
      });
      try {
        const result = await getUserEntries('user-1');

        expect(result.error).not.toBeNull();
        expect(result.data).toEqual([]);
      } finally {
        fromSpy.mockRestore();
        restore();
      }
    });

    it('getAllEntries returns the error, not a server list, while a write waits to upload', async () => {
      setupListMocks([]);
      const restore = failDeviceRead(mockEntriesTable);
      const { mutationManager } = await import('@/services/replication/sharedMutationManager');
      const pending = vi.spyOn(mutationManager, 'getPendingCount').mockResolvedValue(1);
      try {
        const result = await getAllEntries();

        // The guard's own message: the server list was never asked for.
        expect(result.error?.message).toBe(UNSYNCED_UNREADABLE_MESSAGE);
        expect(result.data).toEqual([]);
      } finally {
        pending.mockRestore();
        restore();
      }
    });

    it('getAllEntries does not answer from an unreadable device', async () => {
      setupListMocks([]);
      const restore = failDeviceRead(mockEntriesTable);
      try {
        const result = await getAllEntries();

        // The replica read threw, so the answer came from the server path (the
        // mocked client), never from the device's false empty.
        expect(mockEntriesTable.getAllOrThrow).toHaveBeenCalled();
        expect(mockEntriesTable.getAll).not.toHaveBeenCalled();
        expect(result).toBeDefined();
      } finally {
        restore();
      }
    });
  });

  describe('searchEntries', () => {
    it('searches by armband case-insensitively', async () => {
      const entries = [
        makeEntry({ id: 'match', armband: '101' }),
        makeEntry({ id: 'no-match', armband: '202' }),
      ];
      setupListMocks(entries);

      const result = await searchEntries('101');

      expect(result.data).toHaveLength(1);
      expect((result.data[0] as Record<string, unknown>).id).toBe('match');
    });

    it('searches by handler name case-insensitively', async () => {
      const entries = [
        makeEntry({ id: 'match', handler: 'Jane Smith' }),
        makeEntry({ id: 'no-match', handler: 'Bob Jones' }),
      ];
      setupListMocks(entries);

      const result = await searchEntries('jane');

      expect(result.data).toHaveLength(1);
      expect((result.data[0] as Record<string, unknown>).id).toBe('match');
    });

    it('limits results to 50', async () => {
      const entries = Array.from({ length: 60 }, (_, i) =>
        makeEntry({ id: `e-${i}`, armband: '100' })
      );
      setupListMocks(entries);

      const result = await searchEntries('100');

      expect(result.data).toHaveLength(50);
    });

    it('returns empty for no matches', async () => {
      setupListMocks([makeEntry()]);

      const result = await searchEntries('zzzznonexistent');

      expect(result.data).toEqual([]);
    });
  });

  // -----------------------------------------------------------------------
  // canModifyEntry
  // -----------------------------------------------------------------------
  describe('canModifyEntry', () => {
    it('returns canModify: true when entries are still open', async () => {
      // Entry close date is in the future
      mockShowsTable.getShowById.mockResolvedValue(
        makeShow({ entryCloseDate: '2099-12-31', status: 'published' })
      );

      const result = await canModifyEntry('show-1');

      expect(result.canModify).toBe(true);
    });

    it('returns canModify: false when entry deadline has passed', async () => {
      mockShowsTable.getShowById.mockResolvedValue(
        makeShow({ entryCloseDate: '2020-01-01', status: 'published' })
      );

      const result = await canModifyEntry('show-1');

      expect(result.canModify).toBe(false);
      expect(result.reason).toBe('Entry deadline has passed');
    });

    it('returns canModify: false when show is completed', async () => {
      mockShowsTable.getShowById.mockResolvedValue(
        makeShow({ entryCloseDate: '2099-12-31', status: 'completed' })
      );

      const result = await canModifyEntry('show-1');

      expect(result.canModify).toBe(false);
      expect(result.reason).toBe('Show is no longer active');
    });

    it('returns canModify: false when show is cancelled', async () => {
      mockShowsTable.getShowById.mockResolvedValue(
        makeShow({ entryCloseDate: '2099-12-31', status: 'cancelled' })
      );

      const result = await canModifyEntry('show-1');

      expect(result.canModify).toBe(false);
      expect(result.reason).toBe('Show is no longer active');
    });

    it('returns canModify: false when show not found', async () => {
      mockShowsTable.getShowById.mockResolvedValue(null);

      const result = await canModifyEntry('non-existent');

      expect(result.canModify).toBe(false);
      expect(result.reason).toBe('Show not found');
    });
  });
});
