/**
 * MYK9-3206: a batch of shows (My Entries saving several for offline) leaves the account-wide
 * armbands out of each show's run, and a caller that needs them never joins such a run.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { trialsSync, classesSync, entriesSync, armbandsSync } = vi.hoisted(() => ({
  trialsSync: vi.fn(async (..._args: unknown[]) => ({ success: true })),
  classesSync: vi.fn(async (..._args: unknown[]) => ({ success: true })),
  entriesSync: vi.fn(async (..._args: unknown[]) => ({ success: true })),
  armbandsSync: vi.fn(async (..._args: unknown[]) => ({ success: true })),
}));

vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: {
    getByShow: vi.fn(async () => []),
    sync: (...args: unknown[]) => armbandsSync(...args),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedTrialsTable: {
    sync: (...args: unknown[]) => trialsSync(...args),
    getTrialsByShow: async () => [{ id: 'trial-1' }, { id: 'trial-2' }],
  },
  replicatedClassesTable: { sync: (...args: unknown[]) => classesSync(...args) },
  replicatedEntriesTable: { sync: (...args: unknown[]) => entriesSync(...args) },
}));

import { syncAtShowData } from './atShowDataAdapter';

describe('syncAtShowData skipArmbands', () => {
  beforeEach(() => {
    for (const mock of [trialsSync, classesSync, entriesSync, armbandsSync]) {
      mock.mockReset().mockImplementation(async () => ({ success: true }));
    }
  });

  it('syncs trials, classes and entries but not armbands', async () => {
    await syncAtShowData('skip-a', { skipArmbands: true });
    expect(trialsSync).toHaveBeenCalledTimes(1);
    expect(classesSync).toHaveBeenCalledTimes(2);
    expect(entriesSync).toHaveBeenCalledTimes(1);
    expect(armbandsSync).not.toHaveBeenCalled();
  });

  it('still syncs armbands for an ordinary call', async () => {
    await syncAtShowData('skip-b');
    expect(armbandsSync).toHaveBeenCalledTimes(1);
  });

  it('does not let a caller that needs armbands join a run that skipped them', async () => {
    let release!: () => void;
    entriesSync.mockReturnValueOnce(
      new Promise(resolve => {
        release = () => resolve({ success: true });
      })
    );
    const skipping = syncAtShowData('skip-c', { skipArmbands: true });
    const ordinary = syncAtShowData('skip-c');
    expect(ordinary).not.toBe(skipping);
    release();
    await Promise.all([skipping, ordinary]);
    expect(armbandsSync).toHaveBeenCalledTimes(1);
  });

  it('lets a skipping caller share an ordinary run', async () => {
    let release!: () => void;
    entriesSync.mockReturnValueOnce(
      new Promise(resolve => {
        release = () => resolve({ success: true });
      })
    );
    const ordinary = syncAtShowData('skip-d');
    expect(syncAtShowData('skip-d', { skipArmbands: true })).toBe(ordinary);
    release();
    await ordinary;
  });
});
