// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-3244, through the real adapters the two tables hand the engine: a cold unscoped trials
 * pass and classes pass, run together with `features.classBundle` on, ask the server twice in
 * all (counts, then rows with the lookups) and make no per-table read. With the flag off they
 * read per table as before.
 */
type Adapter = {
  getRemoteRowCount: (args: Record<string, unknown>) => Promise<number | undefined>;
  fetchRemoteRows: (args: Record<string, unknown>) => Promise<Array<Record<string, unknown>>>;
};

const { adapters, from, rpc, flags, pager } = vi.hoisted(() => ({
  adapters: [] as Adapter[],
  from: vi.fn(),
  rpc: vi.fn(),
  flags: { classBundle: true },
  pager: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from, rpc } }));
vi.mock('@/config/features', async importOriginal => {
  const actual = await importOriginal<typeof import('@/config/features')>();
  return {
    ...actual,
    features: new Proxy(actual.features, {
      get: (t, k) => (k === 'classBundle' ? flags.classBundle : t[k as keyof typeof t]),
    }),
  };
});
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'user-a',
}));
vi.mock('@/utils/logger', () => ({ logger: { warn: vi.fn(), log: vi.fn(), error: vi.fn() } }));
vi.mock('@myk9/replication', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/replication')>()),
  syncReplicatedTable: vi.fn(async (_table: unknown, adapter: Adapter) => {
    adapters.push(adapter);
    return { success: true };
  }),
}));
vi.mock('./keysetPager', () => ({ fetchKeysetPages: pager }));
vi.mock('./pastShowsFilter', () => ({
  getPastShowsFilter: async () => null,
  exclusionShrank: () => false,
  commitExclusion: () => undefined,
  excludeIds: (query: unknown) => query,
}));

import { ReplicatedTrialsTable } from './ReplicatedTrialsTable';
import { ReplicatedClassesTable } from './ReplicatedClassesTable';

const trial = {
  id: 'trial-1',
  show_id: 'show-1',
  registry_id: 'AKC',
  updated_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
};
const klass = {
  id: 'class-1',
  trial_id: 'trial-1',
  element: 'Interior',
  level: 'Novice',
  section: null,
  updated_at: '2026-12-01T00:00:00Z',
};
const lookups = {
  show_ids: ['show-1'],
  trials: [{ id: 'trial-1', show_id: 'show-1', registry_id: 'AKC' }],
  show_visibility_settings: [],
  trial_visibility_overrides: [],
  class_visibility_overrides: [],
  sport_class_rules: [],
  judges: [],
  hide_counts: [],
};

const cache = { deleteIfClean: vi.fn(async () => undefined) };

async function adaptersFor() {
  adapters.length = 0;
  const trials = new ReplicatedTrialsTable();
  const classes = new ReplicatedClassesTable();
  for (const table of [trials, classes]) {
    vi.spyOn(table, 'getSyncMetadata').mockResolvedValue(null as never);
  }
  const pending = (trials as unknown as { pendingDeletes: { allIds: () => Promise<Set<string>> } })
    .pendingDeletes;
  vi.spyOn(pending, 'allIds').mockResolvedValue(new Set());
  await trials.sync('');
  await classes.sync('');
  return { trials: adapters[0]!, classes: adapters[1]! };
}

describe('class bundle through the trials and classes adapters (MYK9-3244)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flags.classBundle = true;
    rpc.mockImplementation(async (_name: string, params: { p_mode: string }) =>
      params.p_mode === 'counts'
        ? { data: { bundle_version: 1, counts: { trials: 1, classes: 1 } }, error: null }
        : { data: { bundle_version: 1, trials: [trial], classes: [klass], lookups }, error: null }
    );
  });

  it('a cold unscoped pass of both tables makes two bundle calls and no table read', async () => {
    const { trials, classes } = await adaptersFor();
    const signal = new AbortController().signal;
    const scope = { value: '' };

    const counts = await Promise.all([
      trials.getRemoteRowCount({ scope, signal }),
      classes.getRemoteRowCount({ scope, signal }),
    ]);
    const fetchArgs = { scope, signal, since: 0, forceFullSync: true, cache };
    const [trialRows, classRows] = await Promise.all([
      trials.fetchRemoteRows(fetchArgs),
      classes.fetchRemoteRows(fetchArgs),
    ]);

    expect(counts).toEqual([1, 1]);
    expect(trialRows.map(row => row.id)).toEqual(['trial-1']);
    expect(classRows.map(row => row.id)).toEqual(['class-1']);
    expect(rpc.mock.calls.map(([name, params]) => [name, params.p_mode])).toEqual([
      ['replication_class_bundle', 'counts'],
      ['replication_class_bundle', 'rows'],
    ]);
    expect(from).not.toHaveBeenCalled();
    expect(pager).not.toHaveBeenCalled();
  });

  it('reads per table with the flag off', async () => {
    flags.classBundle = false;
    pager.mockResolvedValue([]);
    const { trials, classes } = await adaptersFor();
    const fetchArgs = { scope: { value: '' }, since: 0, forceFullSync: true, cache };
    await Promise.all([trials.fetchRemoteRows(fetchArgs), classes.fetchRemoteRows(fetchArgs)]);

    expect(rpc).not.toHaveBeenCalledWith('replication_class_bundle', expect.anything());
    expect(pager).toHaveBeenCalledTimes(2);
  });
});
