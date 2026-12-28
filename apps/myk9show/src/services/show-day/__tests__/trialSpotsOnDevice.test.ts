import { beforeEach, describe, expect, it, vi } from 'vitest';

import { trialSpotsOnDevice } from '../trialSpotsOnDevice';

const mocks = vi.hoisted(() => ({ classes: vi.fn(), entries: vi.fn(), pending: vi.fn() }));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { getClassesByTrial: mocks.classes },
  replicatedEntriesTable: {
    getEntriesByClass: mocks.entries,
    countPendingMovesInto: mocks.pending,
  },
}));

describe('trialSpotsOnDevice (MYK9-3672)', () => {
  beforeEach(() => {
    mocks.classes.mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'gone', deletedAt: 'x' }]);
    mocks.entries.mockResolvedValue([
      { entryStatus: 'confirmed' },
      { entry_status: 'pending-payment' },
      { entryStatus: 'moved' },
      { entryStatus: 'confirmed', deletedAt: 'x' },
    ]);
    mocks.pending.mockImplementation(async (id: string) => (id === 'b' ? 1 : 0));
  });

  it('counts seats in every live class plus changes saved offline', async () => {
    expect(await trialSpotsOnDevice({ id: 't1', maxTotalEntries: 7 })).toBe(2);
  });

  it('never goes below zero', async () => {
    expect(await trialSpotsOnDevice({ id: 't1', maxTotalEntries: 3 })).toBe(0);
  });

  it('has no answer without a limit', async () => {
    expect(await trialSpotsOnDevice({ id: 't1', maxTotalEntries: undefined })).toBeNull();
    expect(await trialSpotsOnDevice({ id: 't1', maxTotalEntries: 0 })).toBeNull();
  });
});
