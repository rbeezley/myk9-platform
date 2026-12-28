import { createDatabaseError } from '@/services/database/databaseError';
import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * MYK9-283: getEntriesByClass and getEntriesByTrial must verify online when the
 * local replica has zero rows for the scope, instead of trusting an empty local
 * result as truth.
 *
 * Entries replicate PER SHOW, so a class in a show the caller has not opened
 * this session reads empty locally — and readWithReplicationFallback only falls
 * back to `postgrest` on a THROW, never on a legitimately-shaped-but-cold empty
 * array. The Reports page then reached `dataState: 'ready'` with no rows and
 * printed "No entries found for this selection" over a class holding 63
 * entries, on roughly one cold load in six, and never retracted it because
 * nothing re-ran when the store later filled. The check-in sheet is the sheet a
 * secretary prints on show morning.
 *
 * A class and a trial each sit ENTIRELY inside one per-show replication unit,
 * so unlike the dog scope (getEntriesByDog.onlineFallback.test.ts) empty is the
 * only way these reads can be wrong — which is what `verifyOnlineWhenEmpty`
 * covers.
 *
 * Isolated from entryQueries.replication.test.ts for the same reason as its
 * sibling files: that file's shared supabase mock doesn't support the
 * `.eq().is().order().range()` chain these paged postgrest reads need.
 */

const {
  mockEntriesTable,
  mockDogsTable,
  mockClassesTable,
  mockShowsTable,
  mockTrialsTable,
  mockLoadHandlerPeople,
} = vi.hoisted(() => ({
  mockEntriesTable: {
    getEntriesByClass: vi.fn(),
    getAll: vi.fn().mockResolvedValue([]),
    get getAllOrThrow() {
      return this.getAll;
    },
    getCurrentAuthUserId: async () => 'user-test',
    getSyncMetadata: vi.fn(),
    getReplicatedRow: vi.fn(),
  },
  mockDogsTable: { getAllDogs: vi.fn().mockResolvedValue([]) },
  mockClassesTable: {
    getAll: vi.fn().mockResolvedValue([]),
    get getAllOrThrow() {
      return this.getAll;
    },
    getClassesByTrial: vi.fn().mockResolvedValue([]),
  },
  mockShowsTable: { getAllShows: vi.fn().mockResolvedValue([]) },
  mockTrialsTable: { getAll: vi.fn().mockResolvedValue([]) },
  mockLoadHandlerPeople: vi.fn().mockResolvedValue(new Map()),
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
vi.mock('@/services/database/entries/handlerHydration', () => ({
  loadHandlerPeople: mockLoadHandlerPeople,
}));

const defaultOnlineRow = { id: 'entry-online-1', class: { id: 'c1' } };
let onlineRows: Array<Record<string, unknown>> = [defaultOnlineRow];
let onlineCallCount = 0;
/** MYK9-1162: the ids the held lookup on `view_authenticated_entry_results` returns. */
let heldIds: Array<{ id: string }> = [];

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        // MYK9-1162: the held lookup (see serverHeldFlags.ts).
        in: () => ({
          filter: () => ({
            order: () => ({ range: () => Promise.resolve({ data: heldIds, error: null }) }),
          }),
          // The not-running and armband lookups of an online report read: nothing to add.
          in: () => ({ order: () => ({ range: async () => ({ data: [], error: null }) }) }),
          order: () => ({ range: async () => ({ data: [], error: null }) }),
        }),
        eq: () => ({
          is: () => ({
            // MYK9-767: the online read pages by id (see entryPagedRead.ts).
            order: () => ({
              range: () => {
                onlineCallCount += 1;
                return Promise.resolve({ data: onlineRows, error: null });
              },
            }),
          }),
        }),
      }),
    }),
  },
  logQuery: vi.fn(),
  createDatabaseError,
}));

import { getEntriesByClass, getEntriesByTrial } from '@/services/database/entries';

/** One entry a check-in stored on a device that never synced show s1 (MYK9-746). */
const SINGLE_LOCAL_WRITE = {
  id: 'entry-online-1',
  dogId: null,
  classId: 'c1',
  showId: 's1',
  registrationId: null,
  deletedAt: null,
  entryStatus: 'confirmed',
  runOrder: 1,
};
const SECOND_ONLINE_ROW = { id: 'entry-online-2', class: { id: 'c1' } };

beforeEach(() => {
  // Local rows below come from a show scope that has synced, unless a test says not.
  mockEntriesTable.getSyncMetadata.mockReset();
  mockEntriesTable.getSyncMetadata.mockResolvedValue({
    tableName: 'entries',
    totalRows: 1,
    syncedByAuthUserId: 'user-test',
  });
  // No local row carries an unsaved write unless a test says so.
  mockEntriesTable.getReplicatedRow.mockReset();
  mockEntriesTable.getReplicatedRow.mockImplementation(async (id: string) => ({
    id,
    isDirty: false,
  }));
});

function markDirty(...ids: string[]) {
  mockEntriesTable.getReplicatedRow.mockImplementation(async (id: string) => ({
    id,
    isDirty: ids.includes(id),
  }));
}

describe('getEntriesByClass — cold local replica verifies online', () => {
  beforeEach(() => {
    onlineRows = [defaultOnlineRow];
    onlineCallCount = 0;
    heldIds = [];
    mockLoadHandlerPeople.mockReset();
    mockLoadHandlerPeople.mockResolvedValue(new Map());
  });

  it('falls back to the online read when the local replica has zero rows for the class', async () => {
    mockEntriesTable.getEntriesByClass.mockResolvedValue([]);

    const result = await getEntriesByClass('c1');

    expect(result.data).toHaveLength(1);
    expect((result.data[0] as Record<string, unknown>).id).toBe('entry-online-1');
  });

  it('does not call online when the local replica already has the class’s entries', async () => {
    mockEntriesTable.getEntriesByClass.mockResolvedValue([
      {
        id: 'entry-local-1',
        dogId: null,
        classId: 'c1',
        showId: 's1',
        registrationId: null,
        deletedAt: null,
        entryStatus: 'confirmed',
        runOrder: 1,
      },
    ]);

    const result = await getEntriesByClass('c1');

    expect(result.data).toHaveLength(1);
    expect((result.data[0] as Record<string, unknown>).id).toBe('entry-local-1');
    expect(onlineCallCount).toBe(0);
  });

  it('verifies online when the class holds only a single write to a never-synced show (MYK9-746)', async () => {
    mockEntriesTable.getSyncMetadata.mockResolvedValue({ tableName: 'entries' });
    mockEntriesTable.getEntriesByClass.mockResolvedValue([SINGLE_LOCAL_WRITE]);
    onlineRows = [defaultOnlineRow, SECOND_ONLINE_ROW];

    const result = await getEntriesByClass('c1');

    expect(onlineCallCount).toBe(1);
    // The online rows as-is: the clean local copy never replaces one, so the
    // class relation the online read carries survives.
    expect(result.data).toMatchObject([defaultOnlineRow, SECOND_ONLINE_ROW]);
  });

  it('returns the report error, without an online read, while the class holds an unsaved write', async () => {
    mockEntriesTable.getSyncMetadata.mockResolvedValue({ tableName: 'entries' });
    mockEntriesTable.getEntriesByClass.mockResolvedValue([SINGLE_LOCAL_WRITE]);
    markDirty(SINGLE_LOCAL_WRITE.id);

    const result = await getEntriesByClass('c1');

    expect(onlineCallCount).toBe(0);
    expect(result.error).not.toBeNull();
  });

  it('projects the owner as handler identity when replicated assignment is blank', async () => {
    mockDogsTable.getAllDogs.mockResolvedValue([
      { id: 'dog-owner', name: 'Scout', breed: 'Beagle', ownerId: 'owner-1' },
    ]);
    mockLoadHandlerPeople.mockResolvedValue(
      new Map([['owner-1', { id: 'owner-1', first_name: 'Olivia', last_name: 'Owner' }]])
    );
    mockEntriesTable.getEntriesByClass.mockResolvedValue([
      {
        id: 'entry-owner-handler',
        dogId: 'dog-owner',
        classId: 'c1',
        showId: 's1',
        handler: null,
        handlerId: null,
        deletedAt: null,
        entryStatus: 'confirmed',
        runOrder: 1,
      },
    ]);

    const result = await getEntriesByClass('c1');

    expect(result.data[0]).toMatchObject({
      handler_identity: { name: 'Olivia Owner', source: 'owner' },
    });
    expect(mockLoadHandlerPeople).toHaveBeenCalledWith(['owner-1']);
  });

  it('keeps an unresolved assigned handler unknown instead of using the owner', async () => {
    mockDogsTable.getAllDogs.mockResolvedValue([
      { id: 'dog-owner', name: 'Scout', breed: 'Beagle', ownerId: 'owner-1' },
    ]);
    mockLoadHandlerPeople.mockResolvedValue(
      new Map([['owner-1', { id: 'owner-1', first_name: 'Olivia', last_name: 'Owner' }]])
    );
    mockEntriesTable.getEntriesByClass.mockResolvedValue([
      {
        id: 'entry-unresolved-handler',
        dogId: 'dog-owner',
        classId: 'c1',
        showId: 's1',
        handler: null,
        handlerId: 'missing-handler',
        deletedAt: null,
        entryStatus: 'confirmed',
        runOrder: 1,
      },
    ]);

    const result = await getEntriesByClass('c1');

    expect(result.data[0]).toMatchObject({
      handler_identity: { name: null, source: 'unknown' },
    });
    expect(mockLoadHandlerPeople).toHaveBeenCalledWith(['missing-handler', 'owner-1']);
  });

  it('does not resurrect a locally-tombstoned entry the server still returns as live', async () => {
    // A queued soft-delete not yet synced: isLiveEntry filters it out, so the
    // mapped result is empty and the online read runs. The server has not seen
    // the delete, so it still returns that entry — it must NOT reappear.
    mockEntriesTable.getEntriesByClass.mockResolvedValue([
      {
        id: 'entry-tombstoned',
        dogId: null,
        classId: 'c1',
        showId: 's1',
        registrationId: null,
        deletedAt: '2026-08-31T00:00:00.000Z',
        entryStatus: 'confirmed',
        runOrder: 1,
      },
    ]);
    onlineRows = [{ id: 'entry-tombstoned', class: { id: 'c1' } }];

    const result = await getEntriesByClass('c1');

    expect(result.data).toHaveLength(0);
  });
});

describe('getEntriesByTrial — cold local replica verifies online', () => {
  beforeEach(() => {
    onlineRows = [defaultOnlineRow];
    onlineCallCount = 0;
    mockClassesTable.getClassesByTrial.mockResolvedValue([{ id: 'c1', trialId: 't1' }]);
    mockEntriesTable.getAll.mockResolvedValue([]);
  });

  it('falls back to the online read when the local replica has zero rows for the trial', async () => {
    const result = await getEntriesByTrial('t1');

    expect(result.data).toHaveLength(1);
    expect((result.data[0] as Record<string, unknown>).id).toBe('entry-online-1');
  });

  it('verifies online when the trial holds only a single write to a never-synced show (MYK9-746)', async () => {
    mockEntriesTable.getSyncMetadata.mockResolvedValue({ tableName: 'entries' });
    mockEntriesTable.getAll.mockResolvedValue([SINGLE_LOCAL_WRITE]);
    onlineRows = [defaultOnlineRow, SECOND_ONLINE_ROW];

    const result = await getEntriesByTrial('t1');

    expect(onlineCallCount).toBe(1);
    // Order is the client's newest-first sort after paging (MYK9-767); neither
    // row carries a timestamp here, so only membership is asserted.
    expect(result.data).toHaveLength(2);
    expect(result.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining(defaultOnlineRow),
        expect.objectContaining(SECOND_ONLINE_ROW),
      ])
    );
  });

  it('returns the report error, without an online read, while the trial holds an unsaved write', async () => {
    mockEntriesTable.getSyncMetadata.mockResolvedValue({ tableName: 'entries' });
    mockEntriesTable.getAll.mockResolvedValue([SINGLE_LOCAL_WRITE]);
    markDirty(SINGLE_LOCAL_WRITE.id);

    const result = await getEntriesByTrial('t1');

    expect(onlineCallCount).toBe(0);
    expect(result.error).not.toBeNull();
  });

  it('does not resurrect a locally-tombstoned entry the server still returns as live', async () => {
    // Caught in review of the first cut of this fix: the trial read opted into
    // verifyOnlineWhenEmpty without reporting its tombstones, so a replica
    // holding ONLY a queued delete filtered to empty, triggered the online
    // read, and the not-yet-synced server row put the entry back on the
    // check-in sheet.
    mockEntriesTable.getAll.mockResolvedValue([
      {
        id: 'entry-tombstoned',
        dogId: null,
        classId: 'c1',
        showId: 's1',
        registrationId: null,
        deletedAt: '2026-08-31T00:00:00.000Z',
        entryStatus: 'confirmed',
      },
    ]);
    onlineRows = [{ id: 'entry-tombstoned', class: { id: 'c1' } }];

    const result = await getEntriesByTrial('t1');

    expect(result.data).toHaveLength(0);
  });

  it('still excludes a tombstone whose class is missing from the local class replica', async () => {
    // Second review finding on this path: trial membership is resolved through
    // the local CLASSES replica, which can be cold independently of the entries
    // replica. A tombstone whose class is unknown locally would be dropped from
    // the exclusion list — the one case where it is needed — and the stale
    // server row would put the deleted entry back on the check-in sheet.
    mockClassesTable.getClassesByTrial.mockResolvedValue([]);
    mockEntriesTable.getAll.mockResolvedValue([
      {
        id: 'entry-tombstoned',
        dogId: null,
        classId: 'c-not-in-local-replica',
        showId: 's1',
        registrationId: null,
        deletedAt: '2026-08-31T00:00:00.000Z',
        entryStatus: 'confirmed',
      },
    ]);
    onlineRows = [{ id: 'entry-tombstoned', class: { id: 'c-not-in-local-replica' } }];

    const result = await getEntriesByTrial('t1');

    expect(result.data).toHaveLength(0);
  });
});

describe('online fallbacks carry the server held verdict (MYK9-1162)', () => {
  beforeEach(() => {
    onlineCallCount = 0;
    mockLoadHandlerPeople.mockReset();
    mockLoadHandlerPeople.mockResolvedValue(new Map());
    onlineRows = [
      { id: 'entry-ok', show_id: 's1', class: { id: 'c1' } },
      { id: 'entry-held', show_id: 's1', class: { id: 'c1' } },
    ];
    heldIds = [{ id: 'entry-held' }];
    mockEntriesTable.getEntriesByClass.mockResolvedValue([]);
  });

  const heldFlags = (data: unknown[]) =>
    Object.fromEntries(
      (data as Array<Record<string, unknown>>).map(row => [
        row.id,
        row.awaiting_registration_number === true,
      ])
    );

  it('getEntriesByClass', async () => {
    const result = await getEntriesByClass('c1');
    expect(heldFlags(result.data)).toEqual({ 'entry-ok': false, 'entry-held': true });
  });

  it('getEntriesByTrial', async () => {
    mockClassesTable.getClassesByTrial.mockResolvedValue([]);
    const result = await getEntriesByTrial('t1');
    expect(heldFlags(result.data)).toEqual({ 'entry-ok': false, 'entry-held': true });
  });
});
