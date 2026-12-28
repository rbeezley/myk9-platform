import { createDatabaseError } from '@/services/database/databaseError';
import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * exhibitor-count-integrity (audit #4): getEntriesByShow must verify online when
 * the local replica has zero rows for a show, instead of trusting an empty local
 * result as truth (entries replicate per-show). This drives the styled landing
 * page's "Entries received" count (entries.length); before the fix a cold
 * session showed "0 Entries received" while the exhibitor had entries.
 *
 * Isolated from entryQueries.replication.test.ts for the same reason as
 * getEntriesByDog.onlineFallback.test.ts: that file's shared supabase mock
 * doesn't support the `.eq().is().order()` chain postgrestGetEntriesByShow needs.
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
    sync: vi.fn(),
    getEntriesByShow: vi.fn(),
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
  },
  mockShowsTable: { getAllShows: vi.fn().mockResolvedValue([]) },
  mockTrialsTable: {
    getAll: vi.fn().mockResolvedValue([]),
    get getAllOrThrow() {
      return this.getAll;
    },
  },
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

const defaultOnlineRow = { id: 'entry-online-1', show_id: 's1', class: { id: 'c1' } };
// Mutable so individual tests can model what the SERVER still returns (e.g. a
// row whose delete has not yet synced is still live server-side).
let onlineRows: Array<Record<string, unknown>> = [defaultOnlineRow];

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            // The show read is paged by keyset (MYK9-3683): order, then range.
            order: () => ({ range: () => Promise.resolve({ data: onlineRows, error: null }) }),
          }),
        }),
      }),
    }),
  },
  logQuery: vi.fn(),
  createDatabaseError,
}));

import { getEntriesByShow } from '@/services/database/entries';

describe('getEntriesByShow — cold local replica verifies online', () => {
  beforeEach(() => {
    mockEntriesTable.sync.mockReset();
    mockEntriesTable.sync.mockResolvedValue({ success: true });
    // Cached entries below come from a show scope that has synced before.
    mockEntriesTable.getSyncMetadata.mockReset();
    mockEntriesTable.getSyncMetadata.mockResolvedValue({
      tableName: 'entries',
      totalRows: 1,
      syncedByAuthUserId: 'user-test',
    });
    mockEntriesTable.getReplicatedRow.mockReset();
    mockEntriesTable.getReplicatedRow.mockImplementation(async (id: string) => ({
      id,
      isDirty: false,
    }));
    onlineRows = [defaultOnlineRow];
    mockLoadHandlerPeople.mockReset();
    mockLoadHandlerPeople.mockResolvedValue(new Map());
  });

  it('syncs a populated but incomplete show replica before returning its entries', async () => {
    const local = {
      id: 'container',
      dogId: null,
      classId: null,
      showId: 's1',
      registrationId: null,
      deletedAt: null,
      entryStatus: 'completed',
    };
    mockEntriesTable.getEntriesByShow.mockResolvedValue([local]);
    mockEntriesTable.sync.mockImplementation(async () => {
      mockEntriesTable.getEntriesByShow.mockResolvedValue([
        local,
        { ...local, id: 'willow-interior-52-40' },
      ]);
      return { success: true };
    });
    const result = await getEntriesByShow('s1');
    expect(result.data.map(row => row.id)).toContain('willow-interior-52-40');
    expect(mockEntriesTable.sync).toHaveBeenCalledWith('s1');
  });

  it('retains cached entries when scoped sync throws offline', async () => {
    mockEntriesTable.sync.mockRejectedValue(new Error('offline'));
    mockEntriesTable.getEntriesByShow.mockResolvedValue([
      {
        id: 'offline-entry',
        dogId: null,
        classId: null,
        showId: 's1',
        registrationId: null,
        deletedAt: null,
        entryStatus: 'confirmed',
      },
    ]);
    const result = await getEntriesByShow('s1');
    expect(result.error).toBeNull();
    expect(result.verified).toBe(false);
    expect(result.data.map(row => row.id)).toEqual(['offline-entry']);
  });

  it('does not verify cached entries when scoped sync reports failure', async () => {
    mockEntriesTable.sync.mockResolvedValue({ success: false });
    mockEntriesTable.getEntriesByShow.mockResolvedValue([
      {
        id: 'failed-sync-entry',
        dogId: null,
        classId: null,
        showId: 's1',
        registrationId: null,
        deletedAt: null,
        entryStatus: 'confirmed',
      },
    ]);

    const result = await getEntriesByShow('s1');

    expect(result.error).toBeNull();
    expect(result.verified).toBe(false);
    expect(result.data.map(row => row.id)).toEqual(['failed-sync-entry']);
  });

  it('returns cached entries after three seconds when scoped sync never settles', async () => {
    vi.useFakeTimers();
    try {
      mockEntriesTable.sync.mockReturnValue(new Promise(() => {}));
      mockEntriesTable.getEntriesByShow.mockResolvedValue([
        {
          id: 'cached-entry',
          dogId: null,
          classId: null,
          showId: 's1',
          registrationId: null,
          deletedAt: null,
          entryStatus: 'confirmed',
        },
      ]);
      const pending = getEntriesByShow('s1');
      await vi.advanceTimersByTimeAsync(3000);
      const result = await pending;
      expect(result.error).toBeNull();
      expect(result.verified).toBe(false);
      expect(result.data.map(row => row.id)).toEqual(['cached-entry']);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('verifies online when the only cached entry came from a single write to a never-synced show (MYK9-746)', async () => {
    mockEntriesTable.sync.mockResolvedValue({ success: false });
    mockEntriesTable.getSyncMetadata.mockResolvedValue({ tableName: 'entries' });
    mockEntriesTable.getEntriesByShow.mockResolvedValue([
      {
        id: 'entry-online-1',
        dogId: null,
        classId: null,
        showId: 's1',
        registrationId: null,
        deletedAt: null,
        entryStatus: 'confirmed',
      },
    ]);
    // Newest first, so the older row comes second.
    onlineRows = [
      { ...defaultOnlineRow, created_at: '2026-09-02T00:00:00.000Z' },
      {
        id: 'entry-online-2',
        show_id: 's1',
        class: { id: 'c1' },
        created_at: '2026-09-01T00:00:00.000Z',
      },
    ];

    const result = await getEntriesByShow('s1');

    expect(result.error).toBeNull();
    expect(result.data.map(row => (row as Record<string, unknown>).id)).toEqual([
      'entry-online-1',
      'entry-online-2',
    ]);
    // The online row as-is, with its class relation, not the clean local copy.
    expect((result.data[0] as Record<string, unknown>).class).toEqual({ id: 'c1' });
  });

  it('keeps the local rows, unverified and without an online merge, while a write is unsaved', async () => {
    mockEntriesTable.sync.mockResolvedValue({ success: false });
    mockEntriesTable.getSyncMetadata.mockResolvedValue({ tableName: 'entries' });
    mockEntriesTable.getEntriesByShow.mockResolvedValue([
      {
        id: 'entry-checked-in-offline',
        dogId: null,
        classId: null,
        showId: 's1',
        registrationId: null,
        deletedAt: null,
        entryStatus: 'confirmed',
      },
    ]);
    mockEntriesTable.getReplicatedRow.mockImplementation(async (id: string) => ({
      id,
      isDirty: true,
    }));

    const result = await getEntriesByShow('s1');

    expect(result.error).toBeNull();
    expect(result.verified).toBe(false);
    expect(result.data.map(row => (row as Record<string, unknown>).id)).toEqual([
      'entry-checked-in-offline',
    ]);
  });

  it('falls back to the online read when the local replica has zero rows for the show', async () => {
    mockEntriesTable.getEntriesByShow.mockResolvedValue([]);

    const result = await getEntriesByShow('s1');

    expect(result.data).toHaveLength(1);
    expect(result.verified).toBe(true);
    expect((result.data[0] as Record<string, unknown>).id).toBe('entry-online-1');
  });

  it('does not call online when the local replica already has the show’s entries', async () => {
    mockEntriesTable.getEntriesByShow.mockResolvedValue([
      {
        id: 'entry-local-1',
        dogId: null,
        classId: null,
        showId: 's1',
        registrationId: null,
        deletedAt: null,
        entryStatus: 'confirmed',
      },
    ]);

    const result = await getEntriesByShow('s1');

    expect(result.data).toHaveLength(1);
    expect((result.data[0] as Record<string, unknown>).id).toBe('entry-local-1');
  });

  it('projects the owner as handler identity when replicated assignment is blank', async () => {
    mockDogsTable.getAllDogs.mockResolvedValue([
      { id: 'dog-owner', name: 'Scout', breed: 'Beagle', ownerId: 'owner-1' },
    ]);
    mockLoadHandlerPeople.mockResolvedValue(
      new Map([['owner-1', { id: 'owner-1', first_name: 'Olivia', last_name: 'Owner' }]])
    );
    mockEntriesTable.getEntriesByShow.mockResolvedValue([
      {
        id: 'entry-owner-handler',
        dogId: 'dog-owner',
        classId: 'c1',
        showId: 's1',
        handler: null,
        handlerId: null,
        deletedAt: null,
        entryStatus: 'confirmed',
      },
    ]);

    const result = await getEntriesByShow('s1');

    expect(result.data[0]).toMatchObject({
      handler_identity: { name: 'Olivia Owner', source: 'owner' },
    });
    expect(mockLoadHandlerPeople).toHaveBeenCalledWith(['owner-1']);
  });

  it('does not resurrect a locally-tombstoned entry the server still returns as live', async () => {
    // A queued soft-delete not yet synced: isLiveEntry filters the row out, so
    // the mapped result is empty and the online read runs. The server hasn't
    // seen the delete yet, so it still returns that same entry as live — it must
    // NOT reappear. (A show is a single replication unit, so the only online row
    // in scope here is the tombstoned one.)
    mockEntriesTable.getEntriesByShow.mockResolvedValue([
      {
        id: 'entry-tombstoned',
        dogId: null,
        classId: null,
        showId: 's1',
        registrationId: null,
        deletedAt: '2026-07-09T00:00:00.000Z',
        entryStatus: 'confirmed',
      },
    ]);
    onlineRows = [{ id: 'entry-tombstoned', show_id: 's1', class: { id: 'c1' } }];

    const result = await getEntriesByShow('s1');

    expect(result.data).toHaveLength(0);
    expect(result.data.some(r => (r as Record<string, unknown>).id === 'entry-tombstoned')).toBe(
      false
    );
  });
});
