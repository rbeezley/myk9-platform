/**
 * MYK9-2923: a role downgrade (`clearCachedHideCounts`) that lands while a class sync's
 * `get_shows_class_hide_counts` read is in flight must not let the higher role's counts reach
 * the device, whether the sync was already running or starts after the boundary and would
 * otherwise join the pre-boundary read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseManager, REPLICATION_STORES } from '@myk9/replication';

const { mockFrom, mockRpc } = vi.hoisted(() => ({ mockFrom: vi.fn(), mockRpc: vi.fn() }));

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => 'user-a',
}));
vi.mock('@/utils/logger', () => ({ logger: { warn: vi.fn(), log: vi.fn(), error: vi.fn() } }));

import { ReplicatedClassesTable } from './ReplicatedClassesTable';
import { invalidateClassEnrichment } from './classEnrichmentCache';
import { clearHideCountsOwed } from './hideCountsOwed';

const ID = 'class-1';
const TRIAL = 'trial-1';
const TRIALS = [{ id: TRIAL, show_id: 'show-1', registry_id: 'AKC' }];
const SERVER_CLASS = {
  id: ID,
  trial_id: TRIAL,
  name: 'Novice',
  status: 'in_progress',
  allow_waitlist: false,
  element: 'Interior',
  level: 'Novice',
  version: 4,
  updated_at: '2026-10-27T12:00:00.000Z',
};

/** `classes`: the changed-rows read answers `changed`; a by-id read (owed retry) answers the row. */
function classesBuilder(changed: () => unknown[]) {
  let byId = false;
  const chain = builder([]);
  chain.in = (column: string) => {
    if (column === 'id') byId = true;
    return chain;
  };
  chain.then = (resolve: (value: unknown) => unknown) =>
    resolve({ data: byId ? [SERVER_CLASS] : changed(), error: null });
  return chain;
}

function builder(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const step of ['select', 'in', 'eq', 'not', 'gt', 'order']) chain[step] = () => chain;
  chain.then = (resolve: (value: unknown) => unknown) => resolve({ data: rows, error: null });
  return chain;
}

describe('class sync across a hide-count boundary (MYK9-2923)', () => {
  let table: ReplicatedClassesTable;
  let changedClasses: unknown[];
  let hideCountCalls: Array<(value: { data: unknown; error: null }) => void>;

  const hideCount = async () => (await table.get(ID))?.hideCount;
  const nextHideCountCall = async () => {
    await vi.waitFor(() => expect(hideCountCalls.length).toBeGreaterThan(0));
    return hideCountCalls.shift()!;
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    invalidateClassEnrichment();
    clearHideCountsOwed();
    hideCountCalls = [];
    changedClasses = [SERVER_CLASS];
    await databaseManager.reset();
    const db = await databaseManager.getDatabase('test');
    await db.clear(REPLICATION_STORES.PENDING_MUTATIONS);
    mockFrom.mockImplementation((name: string) => {
      if (name === 'trials') return builder(TRIALS);
      if (name === 'classes') return classesBuilder(() => changedClasses);
      return builder([]);
    });
    mockRpc.mockImplementation((name: string) => {
      if (name !== 'get_shows_class_hide_counts') return Promise.resolve({ data: [], error: null });
      return new Promise(resolve => hideCountCalls.push(resolve));
    });
    table = new ReplicatedClassesTable();
    await table.clearCache();
  });

  afterEach(async () => {
    clearHideCountsOwed();
    await databaseManager.reset();
  });

  it('writes no count from a sync whose lookup resolves after the boundary', async () => {
    const syncing = table.sync(TRIAL);
    const answer = await nextHideCountCall();

    await table.clearCachedHideCounts();
    answer({ data: [{ class_id: ID, num_hides: 9 }], error: null });
    await syncing;

    expect(await hideCount()).toBeUndefined();
  });

  it('does not let a post-boundary sync join the pre-boundary lookup', async () => {
    const before = table.sync(TRIAL);
    const stale = await nextHideCountCall();

    await table.clearCachedHideCounts();
    invalidateClassEnrichment();
    const after = table.sync(TRIAL);
    const fresh = await nextHideCountCall();

    stale({ data: [{ class_id: ID, num_hides: 9 }], error: null });
    fresh({ data: [], error: null });
    await Promise.all([before, after]);

    expect(await hideCount()).toBeUndefined();
  });

  it('starts over after a dropped lookup, so the next sync reads the count again', async () => {
    const syncing = table.sync(TRIAL);
    const answer = await nextHideCountCall();
    await table.clearCachedHideCounts();
    answer({ data: [{ class_id: ID, num_hides: 9 }], error: null });
    await syncing;

    expect((await table.getSyncMetadata(TRIAL))?.lastIncrementalSyncAt ?? 0).toBe(0);
    const next = table.sync(TRIAL);
    (await nextHideCountCall())({ data: [{ class_id: ID, num_hides: 3 }], error: null });
    await next;

    expect(await hideCount()).toBe(3);
  });

  it('strips again when the boundary lands after enrichment, before the sync finishes', async () => {
    const syncing = table.sync(TRIAL);
    (await nextHideCountCall())({ data: [{ class_id: ID, num_hides: 9 }], error: null });
    // Enrichment has returned with the old role's count and the settle write is about to run
    // (MYK9-3000: a new class is saved raw first, then settled with its lookups).
    const spied = table as unknown as { runTransaction: (...args: unknown[]) => Promise<unknown> };
    const original = spied.runTransaction.bind(table);
    let crossed: Promise<void> | undefined;
    vi.spyOn(spied, 'runTransaction').mockImplementation(async (...args) => {
      if (!crossed) {
        crossed = table.clearCachedHideCounts();
        await crossed;
      }
      return original(...args);
    });
    await syncing;

    expect(crossed).toBeDefined();
    expect(await hideCount()).toBeUndefined();
  });

  it('still writes the count when no boundary happens', async () => {
    const syncing = table.sync(TRIAL);
    (await nextHideCountCall())({ data: [{ class_id: ID, num_hides: 9 }], error: null });
    await syncing;

    expect(await hideCount()).toBe(9);
  });
});
