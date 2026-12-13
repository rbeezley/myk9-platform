// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-2907, through the real adapter the table hands the engine: only a full (cold or forced)
 * trial pass starts the trials read, and starts it before the class fetch answers; only a full
 * pass that returns nothing marks the trial empty.
 */
const { adapters, pager, prefetch, noteEmpty } = vi.hoisted(() => ({
  adapters: [] as Array<{
    fetchRemoteRows: (args: Record<string, unknown>) => Promise<unknown[]>;
  }>,
  pager: { resolve: null as null | ((rows: unknown[]) => void) },
  prefetch: vi.fn(),
  noteEmpty: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn() },
}));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'user-a',
}));
vi.mock('@/utils/logger', () => ({ logger: { warn: vi.fn(), log: vi.fn(), error: vi.fn() } }));
vi.mock('@myk9/replication', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/replication')>()),
  syncReplicatedTable: vi.fn(async (_table: unknown, adapter: (typeof adapters)[number]) => {
    adapters.push(adapter);
    return { success: true };
  }),
}));
vi.mock('./keysetPager', () => ({
  fetchKeysetPages: vi.fn(
    () =>
      new Promise<unknown[]>(resolve => {
        pager.resolve = resolve;
      })
  ),
}));
vi.mock('./pastShowsFilter', () => ({
  getPastShowsFilter: async () => null,
  exclusionShrank: () => false,
  commitExclusion: () => undefined,
  excludeIds: (query: unknown) => query,
}));
vi.mock('./classEnrichmentCache', async importOriginal => ({
  ...(await importOriginal<typeof import('./classEnrichmentCache')>()),
  prefetchClassTrials: prefetch,
  noteTrialHadNoClasses: noteEmpty,
}));

import { ReplicatedClassesTable } from './ReplicatedClassesTable';

async function startFetch(args: { forceFullSync: boolean; since: number }) {
  adapters.length = 0;
  await new ReplicatedClassesTable().sync('trial-1');
  const signal = new AbortController().signal;
  const fetching = adapters[0]!.fetchRemoteRows({
    scope: { value: 'trial-1' },
    signal,
    ...args,
  });
  await vi.waitFor(() => expect(pager.resolve).not.toBeNull());
  return { fetching, signal };
}

describe('class trials prefetch through the sync adapter (MYK9-2907)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pager.resolve = null;
  });

  it('starts the trials read before the class fetch answers on a full pass', async () => {
    const { fetching, signal } = await startFetch({ forceFullSync: true, since: 0 });

    expect(prefetch).toHaveBeenCalledWith('trial-1', signal);
    expect(noteEmpty).not.toHaveBeenCalled();

    pager.resolve!([]);
    await fetching;
    expect(noteEmpty).toHaveBeenCalledWith('trial-1');
  });

  it('starts nothing and marks nothing on an incremental poll that finds no change', async () => {
    const { fetching } = await startFetch({ forceFullSync: false, since: 1_700_000_000_000 });
    pager.resolve!([]);
    await fetching;

    expect(prefetch).not.toHaveBeenCalled();
    expect(noteEmpty).not.toHaveBeenCalled();
  });
});
