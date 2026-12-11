import { beforeEach, describe, expect, it, vi } from 'vitest';

const flags = vi.hoisted(() => ({ replicationSkipPastShows: true }));
vi.mock('@/config/features', () => ({ features: flags }));
vi.mock('@myk9/core', () => ({ logger: { warn: vi.fn() } }));

const world = vi.hoisted(() => ({
  show: { status: 'completed' } as { status: string } | null,
  trials: [{ id: 't1' }, { id: 't2' }] as Array<{ id: string }>,
  trialsOk: true,
  calls: [] as string[],
  /** What the device holds: set true by the scoped passes, as the sync metadata would be. */
  whole: false,
  hold: null as Promise<void> | null,
}));
const ok = { success: true };
vi.mock('../ReplicatedShowsTable', () => ({
  replicatedShowsTable: { get: async () => world.show },
}));
vi.mock('../ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: {
    sync: async (scope: string) => {
      world.calls.push(`trials:${scope}`);
      if (world.hold) await world.hold;
      return world.trialsOk ? ok : { success: false, error: 'offline' };
    },
    getTrialsByShow: async () => world.trials,
  },
}));
vi.mock('../ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    sync: async (scope: string) => {
      world.calls.push(`classes:${scope}`);
      world.whole = true;
      return ok;
    },
  },
}));
vi.mock('@/features/offline-readiness/showStructureScopes', () => ({
  gatherShowStructureScopes: async () => ({
    trials: { hydrated: world.whole },
    classes: { hydrated: world.whole },
  }),
}));

import {
  ensureShowLoaded,
  PAST_SHOW_LOAD_DEADLINE_MS,
  resetPastShowLoaderForTests,
} from '../pastShowLoader';

describe('ensureShowLoaded', () => {
  beforeEach(() => {
    resetPastShowLoaderForTests();
    flags.replicationSkipPastShows = true;
    world.show = { status: 'completed' };
    world.trials = [{ id: 't1' }, { id: 't2' }];
    world.trialsOk = true;
    world.whole = false;
    world.hold = null;
    world.calls = [];
  });

  it('does nothing with the flag off or for a show that is not completed', async () => {
    flags.replicationSkipPastShows = false;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    flags.replicationSkipPastShows = true;
    world.show = { status: 'published' };
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    expect(world.calls).toEqual([]);
  });

  it('loads trials and each trial classes online, once', async () => {
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    expect(world.calls).toEqual(['trials:s1', 'classes:t1', 'classes:t2']);

    world.calls = [];
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    expect(world.calls).toEqual([]);
  });

  it('offline: not-downloaded until the show is whole on the device', async () => {
    await expect(ensureShowLoaded('s1', false)).resolves.toBe('not-downloaded');
    world.whole = true;
    await expect(ensureShowLoaded('s1', false)).resolves.toBe('ready');
    expect(world.calls).toEqual([]);
  });

  it('a show that stops being whole (evicted rows) is repaired on the next online open', async () => {
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    world.whole = false;
    world.calls = [];
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    expect(world.calls).toContain('classes:t1');
  });

  it('a failed pass reports failed and is retried on the next open', async () => {
    world.trialsOk = false;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('failed');
    world.trialsOk = true;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
  });

  it('reports pending while the show row is not on the device yet', async () => {
    world.show = null;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('pending');
    expect(world.calls).toEqual([]);
  });

  it('tells every page asking for the show when the network pass starts, even one joining late', async () => {
    let release = () => {};
    world.hold = new Promise<void>(resolve => {
      release = resolve;
    });
    const first = vi.fn();
    const late = vi.fn();
    const running = ensureShowLoaded('s1', true, first);
    await vi.waitFor(() => expect(first).toHaveBeenCalledTimes(1));
    const joined = ensureShowLoaded('s1', true, late);
    expect(late).toHaveBeenCalledTimes(1);
    release();
    await expect(Promise.all([running, joined])).resolves.toEqual(['loaded', 'loaded']);
  });

  it('a stalled download ends as failed at its deadline, and the next ask starts a fresh run', async () => {
    vi.useFakeTimers();
    try {
      world.hold = new Promise<void>(() => undefined);
      const first = ensureShowLoaded('show-stalled', true);
      await vi.advanceTimersByTimeAsync(PAST_SHOW_LOAD_DEADLINE_MS);
      expect(await first).toBe('failed');

      world.hold = null;
      world.calls = [];
      expect(await ensureShowLoaded('show-stalled', true)).toBe('loaded');
      expect(world.calls[0]).toBe('trials:show-stalled');
    } finally {
      vi.useRealTimers();
    }
  });
});
