import { beforeEach, describe, expect, it, vi } from 'vitest';

const load = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({ isNationals: false })));
vi.mock('./paperScoresheetData', () => ({
  loadUnlistedScoredEntries: vi.fn(async () => []),
  loadEntriesWithDogs: load,
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: { getClassById: async () => ({ trialId: 't1' }) },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: { getTrialById: async () => ({ showId: 's1', trialType: 'Obedience' }) },
}));
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { getShowById: show },
}));

import { refreshEntriesAfterSave } from './paperScoresheetReload';

/**
 * MYK9-774: the class read now throws on a failed device read. The refresh
 * runs after a save has landed; a failure is reported as null so the page
 * pauses scoring instead of letting the judge act on the stale list.
 */
describe('refreshEntriesAfterSave', () => {
  // Braced: a function returned from beforeEach runs as a cleanup hook, and
  // mockReset() returns the mock itself (MYK9-787).
  beforeEach(() => {
    load.mockReset();
  });

  it('answers null when the device read fails', async () => {
    load.mockRejectedValue(new Error('Could not read entries on this device'));

    await expect(refreshEntriesAfterSave('class-1')).resolves.toBeNull();
  });

  it('returns the fresh list when the read succeeds', async () => {
    load.mockResolvedValue([]);

    await expect(refreshEntriesAfterSave('class-1')).resolves.toEqual([]);
    expect(load).toHaveBeenCalledWith('class-1');
  });

  // MYK9-3751: the class's own trial decides whether a Qualified needs a time to place.
  it('places an untimed class that has no times', async () => {
    load.mockResolvedValue([
      {
        entryId: 'e1',
        isScored: true,
        result: { time: 0, faults: 0, qualification: 'Qualified' },
      },
    ]);

    await expect(refreshEntriesAfterSave('class-1')).resolves.toMatchObject([{ placement: 1 }]);
  });

  it('places nobody while the show has not reached this device', async () => {
    show.mockResolvedValueOnce(null);
    load.mockResolvedValue([
      { entryId: 'e1', isScored: true, result: { time: 0, faults: 0, qualification: 'Qualified' } },
    ]);

    const [placed] = (await refreshEntriesAfterSave('class-1'))!;
    expect(placed!.placement).toBeUndefined();
  });
});
