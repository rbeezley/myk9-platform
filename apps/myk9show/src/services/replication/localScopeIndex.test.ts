/**
 * MYK9-2579: entries (by show), classes (by trial) and trials (by show) hand the engine a
 * `localScopeIndex`, so a scoped sync reads one show or trial instead of the whole table. The
 * engine's own read behavior is pinned in packages/replication (syncReplicatedTable.scopeIndex).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { capturedAdapters } = vi.hoisted(() => ({
  capturedAdapters: [] as Array<Record<string, unknown>>,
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
  syncReplicatedTable: vi.fn(async (_table: unknown, adapter: Record<string, unknown>) => {
    capturedAdapters.push(adapter);
    return { success: true };
  }),
}));

import { ReplicatedClassesTable } from './ReplicatedClassesTable';
import { ReplicatedEntriesTable } from './ReplicatedEntriesTable';
import { ReplicatedTrialsTable } from './ReplicatedTrialsTable';

describe('local scope index declared by the adapters (MYK9-2579)', () => {
  beforeEach(() => {
    capturedAdapters.length = 0;
  });

  it.each([
    ['entries', () => new ReplicatedEntriesTable().sync('show-1'), 'show'],
    ['classes', () => new ReplicatedClassesTable().sync('trial-1'), 'trial'],
    ['trials', () => new ReplicatedTrialsTable().sync('show-1'), 'show'],
  ])('%s sync reads its scope through the %s index', async (_name, run, expected) => {
    await run();

    expect(capturedAdapters[0]?.localScopeIndex).toBe(expected);
    expect(typeof capturedAdapters[0]?.filterLocalRows).toBe('function');
  });
});
