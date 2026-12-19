// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-3234, through the real adapter the table hands the engine: a refresh the user asked for
 * (`forceFullSync` passed to `sync`) drops the whole enrichment cache, while a pass the engine
 * forces on a cold device only drops entries older than the reuse window, so the trial passes of
 * one cold start share their lookups.
 */
const { adapters, invalidateAll, invalidateStale } = vi.hoisted(() => ({
  adapters: [] as Array<{
    fetchRemoteRows: (args: Record<string, unknown>) => Promise<unknown[]>;
  }>,
  invalidateAll: vi.fn(),
  invalidateStale: vi.fn(),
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
vi.mock('./keysetPager', () => ({ fetchKeysetPages: vi.fn(async () => []) }));
vi.mock('./pastShowsFilter', () => ({
  getPastShowsFilter: async () => null,
  exclusionShrank: () => false,
  commitExclusion: () => undefined,
  excludeIds: (query: unknown) => query,
}));
vi.mock('./classEnrichmentCache', async importOriginal => ({
  ...(await importOriginal<typeof import('./classEnrichmentCache')>()),
  invalidateClassEnrichment: invalidateAll,
  invalidateStaleClassEnrichment: invalidateStale,
  prefetchClassTrials: vi.fn(),
  noteTrialHadNoClasses: vi.fn(),
}));

import { ReplicatedClassesTable } from './ReplicatedClassesTable';

async function forcedPass(syncOptions?: { forceFullSync: true }) {
  adapters.length = 0;
  await new ReplicatedClassesTable().sync('trial-1', syncOptions);
  await adapters[0]!.fetchRemoteRows({
    scope: { value: 'trial-1' },
    signal: new AbortController().signal,
    forceFullSync: true,
    since: 0,
  });
}

describe('forced class passes and the enrichment cache (MYK9-3234)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('drops the whole cache for a refresh the user asked for', async () => {
    await forcedPass({ forceFullSync: true });

    expect(invalidateAll).toHaveBeenCalledTimes(1);
    expect(invalidateStale).not.toHaveBeenCalled();
  });

  it('drops only stale entries for a pass the engine forces on a cold device', async () => {
    await forcedPass();

    expect(invalidateStale).toHaveBeenCalledTimes(1);
    expect(invalidateAll).not.toHaveBeenCalled();
  });
});
