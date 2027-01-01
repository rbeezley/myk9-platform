import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ entries: [] as Array<Record<string, unknown>> }));

vi.mock('../supabaseClient', () => ({ supabase: { from: vi.fn() } }));
// No coin flip is waiting on this device (an unreadable queue would hide the placements).
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { getPendingMutationsForTable: vi.fn(async () => []) },
}));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  assertShowEntriesNotForeign: vi.fn(async () => undefined),
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    getEntriesByShow: vi.fn(async () => mocks.entries),
    getSyncMetadata: vi.fn(async () => ({ totalRows: mocks.entries.length })),
    getCurrentAuthUserId: vi.fn(async () => 'user-1'),
  },
}));
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { getShowById: vi.fn(async () => ({ id: 'show-1', isNationals: false })) },
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: { getAllDogs: vi.fn(async () => []) },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    getAllOrThrow: vi.fn(async () => [
      { id: 'class-1', trialId: 'trial-1', name: 'Container Novice' },
    ]),
  },
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: { getByShow: vi.fn(async () => []) },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: {
    getTrialsByShow: vi.fn(async () => [{ id: 'trial-1', trialType: 'Scent Work' }]),
  },
}));
vi.mock('./handlerHydration', async importOriginal => ({
  ...(await importOriginal<typeof import('./handlerHydration')>()),
  loadHandlerPeople: vi.fn(async () => new Map()),
}));
vi.mock('./secretaryPostgrest', () => ({
  postgrestGetSecretaryPullMetadataMap: vi.fn(async () => new Map()),
}));

import { markServerUnreachable, resetServerReachabilityForTests } from '@/lib/serverReachability';
import { readLocalPlacements } from '@/features/placements/localPlacementStore';
import { withLocalPlacementRows } from './secretaryLocalPlacements';
import { getReplicatedSecretaryEntriesForShow } from './secretaryReadReplication';

function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
}

/** Two scored Qualified dogs; the server has placed neither (the laptop had no connection). */
function scoredClass(syncStatus: 'synced' | 'pending') {
  mocks.entries = [
    ['e1', 40],
    ['e2', 25],
  ].map(([id, time]) => ({
    id,
    showId: 'show-1',
    classId: 'class-1',
    entryStatus: 'confirmed',
    checkInStatus: 'checked-in',
    isScored: true,
    resultStatus: 'qualified',
    totalFaults: 0,
    searchTimeSeconds: time,
    finalPlacement: null,
    _syncStatus: syncStatus,
  }));
}

describe('secretary entries read with the laptop placing a class itself (MYK9-3130)', () => {
  beforeEach(() => {
    resetServerReachabilityForTests();
    localStorage.clear();
    setOnline(true);
  });

  it('offline, a class holding an unsent score is placed from the scores on the device', async () => {
    setOnline(false);
    scoredClass('pending');

    const { data } = await getReplicatedSecretaryEntriesForShow('show-1');

    expect(Object.fromEntries(data.map(e => [e.id, e.final_placement]))).toEqual({ e1: 2, e2: 1 });
    expect(
      readLocalPlacements('show-1', 'user-1').snapshots['class-1']?.entries.e2?.placement
    ).toBe(1);
  });

  it('places a class with a browser link but an unreachable server (a hotspot with a dead uplink, MYK9-3162)', async () => {
    scoredClass('pending');
    markServerUnreachable();

    const { data } = await getReplicatedSecretaryEntriesForShow('show-1');

    expect(Object.fromEntries(data.map(e => [e.id, e.final_placement]))).toEqual({ e1: 2, e2: 1 });
    resetServerReachabilityForTests();
  });

  it('does not place a class while a dog it still owes a run is unscored', async () => {
    setOnline(false);
    scoredClass('pending');
    mocks.entries.push({
      id: 'e3',
      showId: 'show-1',
      classId: 'class-1',
      entryStatus: 'confirmed',
      isScored: false,
      resultStatus: 'pending',
      finalPlacement: null,
      _syncStatus: 'synced',
    });

    const { data } = await getReplicatedSecretaryEntriesForShow('show-1');

    expect(data.map(e => e.final_placement)).toEqual([null, null, null]);
  });

  it('connected, the server placements are shown as they are and nothing is kept', async () => {
    scoredClass('pending');

    const { data } = await getReplicatedSecretaryEntriesForShow('show-1');

    expect(data.map(e => e.final_placement)).toEqual([null, null]);
    expect(readLocalPlacements('show-1', 'user-1').snapshots).toEqual({});
  });

  it('after reconnecting, the laptop placements stay until the server answer was compared', async () => {
    setOnline(false);
    scoredClass('pending');
    await getReplicatedSecretaryEntriesForShow('show-1');

    setOnline(true);
    scoredClass('synced');
    const { data } = await getReplicatedSecretaryEntriesForShow('show-1');

    expect(Object.fromEntries(data.map(e => [e.id, e.final_placement]))).toEqual({ e1: 2, e2: 1 });
  });

  it('prints an unplaced line, not an arbitrary winner, for a tie still waiting for a coin flip', async () => {
    setOnline(false);
    scoredClass('pending');
    mocks.entries.forEach(e => {
      e.searchTimeSeconds = 30;
    });
    const rows = await withLocalPlacementRows(mocks.entries as never, [
      { id: 'e1', final_placement: null },
      { id: 'e2', final_placement: null },
    ]);

    expect(rows.map(r => r.final_placement)).toEqual([null, null]);
  });
});
