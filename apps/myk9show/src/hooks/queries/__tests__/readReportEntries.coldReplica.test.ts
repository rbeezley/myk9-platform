import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createDatabaseError } from '@/services/database/databaseError';
import { ShowEntriesNotSyncedError } from '@/services/database/entries/requireShowEntriesSynced';

/**
 * MYK9-3693: a device that has not synced the show reads its entries online, and those rows carry
 * no results and no left-before-acceptance flag. A report with results or money may not print from
 * them in any scope; sheets and catalogs may. The entry reads are the real ones; only the replica and the server are stood in for.
 */
const mocks = vi.hoisted(() => {
  const localRows: Array<Record<string, unknown>> = [];
  return {
    localRows,
    synced: { value: false },
    refresh: vi.fn(async () => false),
  };
});

vi.mock('@/services/replication/ReplicatedEntriesTable', () => {
  const table = {
    getEntriesByClass: async () => mocks.localRows,
    getEntriesByShow: async () => mocks.localRows,
    getAllOrThrow: async () => mocks.localRows,
    getCurrentAuthUserId: async () => 'user-test',
    getSyncMetadata: async () => ({
      tableName: 'entries',
      ...(mocks.synced.value ? { totalRows: 1, syncedByAuthUserId: 'user-test' } : {}),
    }),
    getReplicatedRow: async (id: string) => ({ id, isDirty: false }),
  };
  return { replicatedEntriesTable: table };
});
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: { getAllDogs: async () => [] },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    getAllOrThrow: async () => [],
    getClassesByTrial: async () => [{ id: 'c1', trialId: 't1' }],
  },
}));
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { getAllShows: async () => [] },
}));
vi.mock('@/services/database/entries/handlerHydration', () => ({
  loadHandlerPeople: async () => new Map(),
  getHandlerPeopleHydrationRevision: () => 0,
}));
vi.mock('@/services/database/entries/refreshShowEntriesForRead', () => ({
  refreshShowEntriesForRead: mocks.refresh,
}));
vi.mock('../reportEntryHydration', () => ({
  hydrateReportEntries: async (entries: unknown[]) => ({
    entries,
    registrationsReadComplete: true,
    catalogProfilesReadComplete: true,
  }),
}));

const ONLINE_ROW = { id: 'entry-online', show_id: 's1', dog_id: 'd1', class: { id: 'c1' } };

vi.mock('@/services/database/supabaseClient', () => {
  const paged = (data: unknown[]) => ({
    order: () => ({ range: async () => ({ data, error: null }) }),
  });
  return {
    supabase: {
      from: (table: string) => ({
        select: () => ({
          // The server's armbands, and the held and not-running lookups on the results view.
          in: () => ({
            ...paged(
              table === 'armbands'
                ? [{ id: 'a1', show_id: 's1', dog_id: 'd1', armband_number: '104' }]
                : []
            ),
            filter: () => paged([]),
            in: () => paged([{ id: 'entry-online', result_status: 'absent' }]),
          }),
          eq: () => ({ is: () => paged([ONLINE_ROW]) }),
        }),
      }),
    },
    logQuery: vi.fn(),
    createDatabaseError,
  };
});
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: { getByShow: async () => [] },
}));

import { readReportEntries } from '../readReportEntries';

const SCOPES = [
  { name: 'whole show', trialId: 'all', classId: 'all' },
  { name: 'one trial', trialId: 't1', classId: 'all' },
  { name: 'one class', trialId: 't1', classId: 'c1' },
] as const;

const LOCAL_ROW = {
  id: 'entry-local',
  dogId: null,
  classId: 'c1',
  showId: 's1',
  registrationId: null,
  deletedAt: null,
  entryStatus: 'confirmed',
  runOrder: 1,
};

describe.each(SCOPES)('readReportEntries, $name (MYK9-3693)', ({ trialId, classId }) => {
  const read = (needsSavedCopy = true) =>
    readReportEntries({ showId: 's1', trialId, classId, replicaNoticed: false, needsSavedCopy });

  beforeEach(() => {
    mocks.localRows.length = 0;
    mocks.synced.value = false;
    mocks.refresh.mockClear();
  });

  it('lets a sheet with no results print the online rows', async () => {
    const result = await read(false);

    expect(result.entries.map(entry => entry.id)).toEqual(['entry-online']);
  });

  it('gives the sheet the armband and the absent result the entries table lacks', async () => {
    const result = await read(false);

    expect(result.entries).toMatchObject([{ armband: '104', result_status: 'absent' }]);
  });

  it('refuses a cold replica instead of printing the online rows', async () => {
    await expect(read()).rejects.toThrow(ShowEntriesNotSyncedError);
    // The read asked for the show first, so a retry can succeed.
    expect(mocks.refresh).toHaveBeenCalledWith('s1');
  });

  it('refuses rows from a show that never finished syncing', async () => {
    mocks.localRows.push(LOCAL_ROW);

    await expect(read()).rejects.toThrow(ShowEntriesNotSyncedError);
  });

  it('reads the device copy once the show has synced', async () => {
    mocks.localRows.push(LOCAL_ROW);
    mocks.synced.value = true;

    const result = await read();

    expect(result.entries.map(entry => entry.id)).toEqual(['entry-local']);
  });
});
