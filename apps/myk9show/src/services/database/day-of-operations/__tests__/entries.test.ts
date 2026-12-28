import { createDatabaseError } from '@/services/database/databaseError';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createChainableQuery, mockSupabase } from '@/test/mocks/supabase';
import { getClassesWithCapacity, searchDogs } from '../entries';

const replicationMocks = vi.hoisted(() => ({
  getEntriesByShow: vi.fn(),
  pendingMoveTargets: vi.fn(),
  getClassesByTrial: vi.fn(),
  getTrialsByShow: vi.fn(),
  searchReplicatedDogs: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: mockSupabase,
  logQuery: vi.fn(),
  createDatabaseError,
}));

// This show has completed a scoped entries sync on this device (MYK9-761).
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    getCurrentAuthUserId: async () => 'user-test',
    getSyncMetadata: async () => ({
      tableName: 'entries',
      totalRows: 1,
      syncedByAuthUserId: 'user-test',
    }),
  },
}));

vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: {
    getEntriesByShow: (...args: unknown[]) => replicationMocks.getEntriesByShow(...args),
    pendingMoveTargets: () => replicationMocks.pendingMoveTargets(),
  },
  replicatedClassesTable: {
    getClassesByTrial: (...args: unknown[]) => replicationMocks.getClassesByTrial(...args),
  },
  replicatedTrialsTable: {
    getTrialsByShow: (...args: unknown[]) => replicationMocks.getTrialsByShow(...args),
  },
  replicatedDogsTable: {
    searchDogs: (...args: unknown[]) => replicationMocks.searchReplicatedDogs(...args),
  },
}));

describe('day-of entry reads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabase.from.mockReset();
    replicationMocks.getEntriesByShow.mockResolvedValue([{ id: 'existing-1', armband: '12' }]);
    replicationMocks.getTrialsByShow.mockResolvedValue([{ id: 'trial-1' }]);
    replicationMocks.getClassesByTrial.mockResolvedValue([
      { id: 'class-1', name: 'Novice A', trialId: 'trial-1', maxEntries: 2 },
      {
        id: 'class-deleted',
        name: 'Deleted Class',
        trialId: 'trial-1',
        maxEntries: 2,
        deletedAt: '2026-06-05T12:00:00.000Z',
      },
    ]);
    replicationMocks.searchReplicatedDogs.mockResolvedValue([
      {
        id: 'dog-1',
        name: 'Rocket Dog',
        callName: 'Rocket',
        breed: 'Border Collie',
        ownerId: 'person-1',
        status: 'active',
      },
      {
        id: 'dog-inactive',
        name: 'Rocket Retired',
        callName: 'Retired',
        breed: 'Border Collie',
        ownerId: 'person-2',
        status: 'inactive',
      },
      {
        id: 'dog-deleted',
        name: 'Rocket Deleted',
        callName: 'Deleted',
        breed: 'Border Collie',
        ownerId: 'person-3',
        status: 'active',
        deletedAt: '2026-06-05T12:00:00.000Z',
      },
    ]);
  });

  it('loads class capacity from replicated trials, classes, and show entries', async () => {
    replicationMocks.getEntriesByShow.mockResolvedValue([
      { id: 'entry-1', classId: 'class-1', entryStatus: 'confirmed' },
      {
        id: 'entry-deleted',
        classId: 'class-1',
        entryStatus: 'confirmed',
        deletedAt: '2026-06-05T12:00:00.000Z',
      },
    ]);

    const result = await getClassesWithCapacity('show-1');

    expect(replicationMocks.getTrialsByShow).toHaveBeenCalledWith('show-1');
    expect(replicationMocks.getClassesByTrial).toHaveBeenCalledWith('trial-1');
    expect(replicationMocks.getEntriesByShow).toHaveBeenCalledWith('show-1');
    expect(mockSupabase.from).not.toHaveBeenCalled();
    expect(result.data).toEqual([
      {
        id: 'class-1',
        name: 'Novice A',
        class_number: null,
        max_entries: 2,
        trial_id: 'trial-1',
        accepted_count: 1,
        available_spots: 1,
        trial_available_spots: null,
        element: null,
        level: null,
        section: null,
      },
    ]);
  });

  it('gives each class its trial spots left, reading saved class changes once (MYK9-3672)', async () => {
    replicationMocks.getTrialsByShow.mockResolvedValue([
      { id: 'trial-1', maxTotalEntries: 5 },
      { id: 'trial-2', maxTotalEntries: 1 },
      { id: 'trial-3' },
    ]);
    replicationMocks.getClassesByTrial.mockImplementation(async (trialId: string) => [
      { id: `${trialId}-class`, name: trialId, trialId },
    ]);
    replicationMocks.getEntriesByShow.mockResolvedValue([
      { id: 'e1', classId: 'trial-1-class', entryStatus: 'confirmed' },
      { id: 'e2', classId: 'trial-3-class', entryStatus: 'confirmed' },
    ]);
    replicationMocks.pendingMoveTargets.mockResolvedValue(['trial-1-class', 'trial-2-class']);

    const result = await getClassesWithCapacity('show-1');

    expect(result.data.map(cls => [cls.trial_id, cls.trial_available_spots])).toEqual([
      ['trial-1', 3],
      ['trial-2', 0],
      ['trial-3', null],
    ]);
    expect(replicationMocks.pendingMoveTargets).toHaveBeenCalledTimes(1);
  });

  it("counts the seats the server's capacity gate counts, not only confirmed and checked-in (MYK9-754)", async () => {
    replicationMocks.getEntriesByShow.mockResolvedValue([
      { id: 'e-submitted', classId: 'class-1', entryStatus: 'submitted' },
      { id: 'e-paid', classId: 'class-1', entry_status: 'paid' },
      { id: 'e-withdrawn', classId: 'class-1', entryStatus: 'withdrawn' },
    ]);

    const result = await getClassesWithCapacity('show-1');

    expect(result.data?.[0]).toMatchObject({ accepted_count: 2, available_spots: 0 });
  });

  it('searches day-of entry dogs from the replicated dog table', async () => {
    mockSupabase.from.mockReturnValue(
      createChainableQuery({
        data: [{ id: 'person-1', first_name: 'Jamie', last_name: 'Walker' }],
        error: null,
      })
    );

    const result = await searchDogs('Rocket');

    expect(replicationMocks.searchReplicatedDogs).toHaveBeenCalledWith('Rocket');
    expect(mockSupabase.from).toHaveBeenCalledWith('people');
    expect(result.data).toEqual([
      {
        id: 'dog-1',
        name: 'Rocket Dog',
        call_name: 'Rocket',
        breed: 'Border Collie',
        owner: {
          id: 'person-1',
          first_name: 'Jamie',
          last_name: 'Walker',
        },
      },
    ]);
  });

  it('keeps replicated dog results when owner name lookup is unavailable', async () => {
    mockSupabase.from.mockImplementation(() => {
      throw new Error('offline');
    });

    const result = await searchDogs('Rocket');

    expect(replicationMocks.searchReplicatedDogs).toHaveBeenCalledWith('Rocket');
    expect(result.data).toEqual([
      {
        id: 'dog-1',
        name: 'Rocket Dog',
        call_name: 'Rocket',
        breed: 'Border Collie',
        owner: null,
      },
    ]);
  });
});
