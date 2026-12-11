import { beforeEach, describe, expect, it, vi } from 'vitest';

const flags = vi.hoisted(() => ({ replicationSkipPastShows: true }));
vi.mock('@/config/features', () => ({ features: flags }));

const world = vi.hoisted(() => ({
  remote: { data: null as unknown, error: null as unknown },
  calls: [] as string[],
  trialsOk: true,
  classes: {} as Record<string, { trialId: string }>,
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => world.remote }) }),
    }),
  },
}));
vi.mock('../ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: {
    sync: async (scope: string) => {
      world.calls.push(`trials:${scope}`);
      return { success: world.trialsOk };
    },
  },
}));
vi.mock('../ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    sync: async (scope: string) => {
      world.calls.push(`classes:${scope}`);
      return { success: true };
    },
    getClassById: async (id: string) => world.classes[id] ?? null,
  },
}));

import { hydrateClassScope } from '../hydrateClassScope';
import { refreshClassScopes } from '../refreshClassScopes';

describe('hydrateClassScope', () => {
  beforeEach(() => {
    flags.replicationSkipPastShows = true;
    world.calls = [];
    world.trialsOk = true;
    world.remote = { data: { trial_id: 't1', trials: { show_id: 's1' } }, error: null };
  });

  it('downloads the class trial scope and says found', async () => {
    expect(await hydrateClassScope('c1', true)).toBe('found');
    expect(world.calls).toEqual(['trials:s1', 'classes:t1']);
  });

  it('says missing when the server has no such class, or the skip is off', async () => {
    world.remote = { data: null, error: null };
    expect(await hydrateClassScope('c1', true)).toBe('missing');
    flags.replicationSkipPastShows = false;
    expect(await hydrateClassScope('c1', true)).toBe('missing');
  });

  it('says unavailable offline or when a request fails, never missing', async () => {
    expect(await hydrateClassScope('c1', false)).toBe('unavailable');
    world.remote = { data: null, error: { message: 'x' } };
    expect(await hydrateClassScope('c1', true)).toBe('unavailable');
    world.remote = { data: { trial_id: 't1', trials: [{ show_id: 's1' }] }, error: null };
    world.trialsOk = false;
    expect(await hydrateClassScope('c1', true)).toBe('unavailable');
  });
});

describe('refreshClassScopes', () => {
  beforeEach(() => {
    flags.replicationSkipPastShows = true;
    world.calls = [];
    world.classes = { c1: { trialId: 'tA' }, c2: { trialId: 'tA' }, c3: { trialId: 'tB' } };
  });

  it('syncs each edited class trial scope once after the unscoped pass', async () => {
    await refreshClassScopes(['c1', 'c2', 'c3'], 'tC');
    expect(world.calls).toEqual(['classes:', 'classes:tC', 'classes:tA', 'classes:tB']);
  });

  it('is the old unscoped pass alone with the skip off', async () => {
    flags.replicationSkipPastShows = false;
    await refreshClassScopes(['c1']);
    expect(world.calls).toEqual(['classes:']);
  });
});
