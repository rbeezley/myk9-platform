import { beforeEach, describe, expect, it, vi } from 'vitest';

const flags = vi.hoisted(() => ({ replicationSkipPastShows: true }));
vi.mock('@/config/features', () => ({ features: flags }));
vi.mock('@myk9/core', () => ({ logger: { warn: vi.fn() } }));

const tables = vi.hoisted(() => ({
  show: { status: 'completed' } as { status: string } | null,
  trials: [{ id: 't1' }, { id: 't2' }] as Array<{ id: string }>,
  trialsOk: true,
  classes: [{ id: 'c1' }] as Array<{ id: string }>,
  calls: [] as string[],
}));
const ok = { success: true };
vi.mock('../ReplicatedShowsTable', () => ({
  replicatedShowsTable: { get: async () => tables.show },
}));
vi.mock('../ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: {
    sync: async (scope: string) => {
      tables.calls.push(`trials:${scope}`);
      return tables.trialsOk ? ok : { success: false, error: 'offline' };
    },
    getTrialsByShow: async () => tables.trials,
  },
}));
vi.mock('../ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    sync: async (scope: string) => {
      tables.calls.push(`classes:${scope}`);
      return ok;
    },
    getClassesByTrial: async () => tables.classes,
  },
}));

import {
  clearPastShowsLoaded,
  ensureShowLoaded,
  resetPastShowLoaderForTests,
} from '../pastShowLoader';

describe('ensureShowLoaded', () => {
  beforeEach(() => {
    localStorage.clear();
    resetPastShowLoaderForTests();
    flags.replicationSkipPastShows = true;
    tables.show = { status: 'completed' };
    tables.trials = [{ id: 't1' }, { id: 't2' }];
    tables.trialsOk = true;
    tables.classes = [{ id: 'c1' }];
    tables.calls = [];
  });

  it('does nothing with the flag off or for a show that is not completed', async () => {
    flags.replicationSkipPastShows = false;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    flags.replicationSkipPastShows = true;
    tables.show = { status: 'published' };
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    expect(tables.calls).toEqual([]);
  });

  it('loads trials and each trial classes online, once', async () => {
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    expect(tables.calls).toEqual(['trials:s1', 'classes:t1', 'classes:t2']);

    tables.calls = [];
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    expect(tables.calls).toEqual([]);
  });

  it('offline: not-downloaded with nothing cached, ready with cached trials', async () => {
    tables.trials = [];
    await expect(ensureShowLoaded('s1', false)).resolves.toBe('not-downloaded');
    tables.trials = [{ id: 't1' }];
    await expect(ensureShowLoaded('s1', false)).resolves.toBe('ready');
    expect(tables.calls).toEqual([]);
  });

  it('a failed pass reports failed and is retried on the next open', async () => {
    tables.trialsOk = false;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('failed');
    tables.trialsOk = true;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
  });

  it('reports pending while the show row is not on the device yet', async () => {
    tables.show = null;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('pending');
    expect(tables.calls).toEqual([]);
  });

  it('a loaded marker without cached rows reloads, and sign-out forgets the markers', async () => {
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    tables.trials = [];
    tables.calls = [];
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    expect(tables.calls).toContain('trials:s1');

    tables.trials = [{ id: 't1' }];
    clearPastShowsLoaded();
    tables.calls = [];
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    expect(tables.calls).toContain('trials:s1');
  });

  it('a marker with cached trials but no cached classes still reloads, or says not downloaded', async () => {
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    tables.classes = [];
    await expect(ensureShowLoaded('s1', false)).resolves.toBe('not-downloaded');
    tables.calls = [];
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    expect(tables.calls).toContain('classes:t1');
  });

  it('tells the page when the network pass starts', async () => {
    const started = vi.fn();
    await ensureShowLoaded('s1', true, started);
    expect(started).toHaveBeenCalledTimes(1);
  });
});
