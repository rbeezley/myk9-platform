import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-3257: the online roster reads registrations from the device copy when the replica finished a
 * recent sync that reached the server's count, and from the server for dogs the replica has none for.
 */

const { replica, flags } = vi.hoisted(() => ({
  flags: { rosterRegistrationsFromReplica: true },
  replica: {
    getSyncMetadata: vi.fn(),
    getRegistrationsForDogs: vi.fn(),
  },
}));
vi.mock('@/config/features', () => ({ features: flags }));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: replica,
}));

import {
  replicaIsCurrent,
  readRosterRegistrations,
  ROSTER_REPLICA_MAX_AGE_MS,
  type RosterRegistrationsRead,
} from '../rosterRegistrations';

const NOW = 1_800_000_000_000;
const current = {
  lastFullSyncAt: NOW - 60 * 60 * 1000,
  lastIncrementalSyncAt: NOW - 30_000,
  syncStatus: 'idle' as const,
  totalRows: 10,
  expectedRemoteRows: 10,
};
const row = (dogId: string, id = `r-${dogId}`) => ({ id, dog_id: dogId, organization: 'AKC' });
const serverAnswer = (rows: Record<string, unknown>[]): RosterRegistrationsRead => ({
  data: rows,
  error: null,
  answered: 1,
  unreachableDogIds: [],
});

describe('replicaIsCurrent', () => {
  it('trusts a finished, recent sync that reached the server count', () => {
    expect(replicaIsCurrent(current, NOW)).toBe(true);
  });
  it.each([
    ['no metadata', null],
    ['never fully synced', { ...current, lastFullSyncAt: 0 }],
    ['last sync errored', { ...current, syncStatus: 'error' as const }],
    [
      'older than the age window',
      {
        ...current,
        lastFullSyncAt: NOW - ROSTER_REPLICA_MAX_AGE_MS - 1,
        lastIncrementalSyncAt: NOW - ROSTER_REPLICA_MAX_AGE_MS - 1,
      },
    ],
    ['fewer rows cached than the server had', { ...current, totalRows: 9 }],
  ])('refuses: %s', (_label, metadata) => {
    expect(replicaIsCurrent(metadata, NOW)).toBe(false);
  });
  it('trusts a sync that recorded no server count', () => {
    const { expectedRemoteRows: _omit, ...withoutCount } = current;
    expect(replicaIsCurrent(withoutCount, NOW)).toBe(true);
  });
});

describe('readRosterRegistrations', () => {
  const readServer = vi.fn<(ids: string[]) => Promise<RosterRegistrationsRead>>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    flags.rosterRegistrationsFromReplica = true;
    replica.getSyncMetadata.mockResolvedValue(current);
    readServer.mockImplementation(async ids => serverAnswer(ids.map(id => row(id, `s-${id}`))));
  });

  it('answers from the replica without asking the server when every dog has a registration', async () => {
    replica.getRegistrationsForDogs.mockResolvedValue([row('d1'), row('d2')]);
    const result = await readRosterRegistrations(['d1', 'd2'], readServer);
    expect(readServer).not.toHaveBeenCalled();
    expect(result.data).toEqual([row('d1'), row('d2')]);
    expect(result.error).toBeNull();
  });

  it('asks the server only for the dogs the replica holds no registration for', async () => {
    replica.getRegistrationsForDogs.mockResolvedValue([row('d1')]);
    const result = await readRosterRegistrations(['d1', 'd2'], readServer);
    expect(readServer).toHaveBeenCalledExactlyOnceWith(['d2']);
    expect(result.data).toEqual([row('d1'), row('d2', 's-d2')]);
  });

  it('keeps the server error for the missing dogs and the replica rows it did have', async () => {
    replica.getRegistrationsForDogs.mockResolvedValue([row('d1')]);
    const failure = new Error('boom');
    readServer.mockResolvedValue({
      data: null,
      error: failure,
      answered: 0,
      unreachableDogIds: [],
    });
    const result = await readRosterRegistrations(['d1', 'd2'], readServer);
    expect(result.error).toBe(failure);
  });

  it('reads the whole list from the server when the replica is not current', async () => {
    replica.getSyncMetadata.mockResolvedValue({ ...current, syncStatus: 'error' });
    await readRosterRegistrations(['d1', 'd2'], readServer);
    expect(readServer).toHaveBeenCalledExactlyOnceWith(['d1', 'd2']);
    expect(replica.getRegistrationsForDogs).not.toHaveBeenCalled();
  });

  it('reads the whole list from the server when the replica cannot be read', async () => {
    replica.getRegistrationsForDogs.mockRejectedValue(new Error('idb gone'));
    await readRosterRegistrations(['d1'], readServer);
    expect(readServer).toHaveBeenCalledExactlyOnceWith(['d1']);
  });

  it('reads from the server when the kill switch is off', async () => {
    flags.rosterRegistrationsFromReplica = false;
    await readRosterRegistrations(['d1'], readServer);
    expect(replica.getSyncMetadata).not.toHaveBeenCalled();
    expect(readServer).toHaveBeenCalledExactlyOnceWith(['d1']);
  });
});
