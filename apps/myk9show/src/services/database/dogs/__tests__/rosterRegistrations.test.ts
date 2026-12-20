import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-3257: the online roster reads registrations from the device copy when the replica is whole
 * and was checked recently, and from the server for dogs the replica cannot answer for.
 */

const { replica, flags } = vi.hoisted(() => ({
  flags: { rosterRegistrationsFromReplica: true },
  replica: {
    getSyncMetadata: vi.fn(),
    lastCompletedSyncAt: vi.fn(),
    getServerBackedRegistrationsForDogs: vi.fn(),
  },
}));
vi.mock('@/config/features', () => ({ features: flags }));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: replica,
}));

import {
  checkedRecently,
  readRosterRegistrations,
  replicaIsWhole,
  ROSTER_REPLICA_MAX_AGE_MS,
  type RosterRegistrationsRead,
} from '../rosterRegistrations';

const NOW = 1_800_000_000_000;
const whole = {
  lastFullSyncAt: NOW - 60 * 60 * 1000,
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

describe('replicaIsWhole', () => {
  it('trusts a finished full sync whose cached rows reached the server count', () => {
    expect(replicaIsWhole(whole)).toBe(true);
  });
  it.each([
    ['no metadata', null],
    ['never fully synced', { ...whole, lastFullSyncAt: 0 }],
    ['the last pass failed', { ...whole, syncStatus: 'error' as const }],
    ['fewer rows cached than the server had', { ...whole, totalRows: 9 }],
    ['no server count was ever recorded', { ...whole, expectedRemoteRows: undefined }],
  ])('refuses: %s', (_label, metadata) => {
    expect(replicaIsWhole(metadata)).toBe(false);
  });
});

describe('checkedRecently', () => {
  it('accepts a pass inside the window and refuses an older one, none, or a corrupt time', () => {
    expect(checkedRecently(NOW - 30_000, NOW)).toBe(true);
    expect(checkedRecently(NOW - ROSTER_REPLICA_MAX_AGE_MS, NOW)).toBe(true);
    expect(checkedRecently(NOW - ROSTER_REPLICA_MAX_AGE_MS - 1, NOW)).toBe(false);
    expect(checkedRecently(null, NOW)).toBe(false);
    expect(checkedRecently(Number.NaN, NOW)).toBe(false);
  });
});

describe('readRosterRegistrations', () => {
  const readServer = vi.fn<(ids: string[]) => Promise<RosterRegistrationsRead>>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    flags.rosterRegistrationsFromReplica = true;
    replica.getSyncMetadata.mockResolvedValue(whole);
    replica.lastCompletedSyncAt.mockResolvedValue(NOW - 30_000);
    readServer.mockImplementation(async ids => serverAnswer(ids.map(id => row(id, `s-${id}`))));
  });

  it('answers from the replica without asking the server when every dog has a registration', async () => {
    replica.getServerBackedRegistrationsForDogs.mockResolvedValue([row('d1'), row('d2')]);
    const result = await readRosterRegistrations(['d1', 'd2'], readServer);
    expect(readServer).not.toHaveBeenCalled();
    expect(result.data).toEqual([row('d1'), row('d2')]);
    expect(result.error).toBeNull();
  });

  it('asks the server only for the dogs the replica cannot answer for', async () => {
    replica.getServerBackedRegistrationsForDogs.mockResolvedValue([row('d1')]);
    const result = await readRosterRegistrations(['d1', 'd2'], readServer);
    expect(readServer).toHaveBeenCalledExactlyOnceWith(['d2']);
    expect(result.data).toEqual([row('d1'), row('d2', 's-d2')]);
  });

  it('keeps the replica rows and the error when the server cannot answer for the rest', async () => {
    replica.getServerBackedRegistrationsForDogs.mockResolvedValue([row('d1')]);
    const failure = new Error('boom');
    readServer.mockResolvedValue({
      data: null,
      error: failure,
      answered: 0,
      unreachableDogIds: ['d2'],
    });
    const result = await readRosterRegistrations(['d1', 'd2'], readServer);
    expect(result.error).toBe(failure);
    expect(result.data).toEqual([row('d1')]);
    expect(result.unreachableDogIds).toEqual(['d2']);
  });

  it.each([
    [
      'the replica is not whole',
      () => replica.getSyncMetadata.mockResolvedValue({ ...whole, syncStatus: 'error' }),
    ],
    [
      'no pass has finished on this page load',
      () => replica.lastCompletedSyncAt.mockResolvedValue(null),
    ],
    [
      'the last pass is older than the window',
      () => replica.lastCompletedSyncAt.mockResolvedValue(NOW - ROSTER_REPLICA_MAX_AGE_MS - 1),
    ],
    [
      'the replica cannot be read',
      () => replica.getServerBackedRegistrationsForDogs.mockRejectedValue(new Error('idb gone')),
    ],
  ])('reads the whole list from the server when %s', async (_label, arrange) => {
    arrange();
    await readRosterRegistrations(['d1', 'd2'], readServer);
    expect(readServer).toHaveBeenCalledExactlyOnceWith(['d1', 'd2']);
  });

  it('reads from the server when the kill switch is off', async () => {
    flags.rosterRegistrationsFromReplica = false;
    await readRosterRegistrations(['d1'], readServer);
    expect(replica.getSyncMetadata).not.toHaveBeenCalled();
    expect(readServer).toHaveBeenCalledExactlyOnceWith(['d1']);
  });
});
