/**
 * MYK9-3000: a class new to this device is saved after one round trip, marked pending, and
 * settled once its lookups answer. A pending class is retried by id, settles only from a
 * complete answer (until the attempt cap), and never overwrites a row that changed meanwhile.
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
import { SETTLE_ATTEMPT_CAP } from './classEnrichmentSettle';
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

function builder(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const step of ['select', 'in', 'eq', 'not', 'gt', 'order']) chain[step] = () => chain;
  chain.then = (resolve: (value: unknown) => unknown) => resolve({ data: rows, error: null });
  return chain;
}

/** `classes`: the changed-rows read answers `changed`; a by-id read answers the row. */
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

describe('cold class list applies first (MYK9-3000)', () => {
  let table: ReplicatedClassesTable;
  let changedClasses: unknown[];
  let hideCountCalls: Array<(value: { data: unknown; error: unknown }) => void>;
  let lookupMode: 'hold' | 'down' | 'ok';
  let judgesDown = false;

  const saved = () => table.get(ID);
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
    lookupMode = 'hold';
    judgesDown = false;
    await databaseManager.reset();
    const db = await databaseManager.getDatabase('test');
    await db.clear(REPLICATION_STORES.PENDING_MUTATIONS);
    mockFrom.mockImplementation((name: string) => {
      if (name === 'trials') return builder(TRIALS);
      if (name === 'classes') return classesBuilder(() => changedClasses);
      return builder([]);
    });
    mockRpc.mockImplementation((name: string) => {
      if (name === 'get_shows_judges' && judgesDown) {
        return Promise.resolve({ data: null, error: { message: 'judges down' } });
      }
      if (name !== 'get_shows_class_hide_counts') return Promise.resolve({ data: [], error: null });
      if (lookupMode === 'down') {
        return Promise.resolve({ data: null, error: { message: 'rpc down' } });
      }
      if (lookupMode === 'ok') {
        return Promise.resolve({ data: [{ class_id: ID, num_hides: 7 }], error: null });
      }
      return new Promise(resolve => hideCountCalls.push(resolve));
    });
    table = new ReplicatedClassesTable();
    await table.clearCache();
  });

  afterEach(async () => {
    clearHideCountsOwed();
    await databaseManager.reset();
  });

  it('saves a new class pending while its lookups are still out, then settles it', async () => {
    const syncing = table.sync(TRIAL);
    const answer = await nextHideCountCall();

    expect(await saved()).toMatchObject({ id: ID, name: 'Novice', enrichmentPending: true });

    answer({ data: [{ class_id: ID, num_hides: 7 }], error: null });
    await syncing;

    const settled = await saved();
    expect(settled?.enrichmentPending).toBeUndefined();
    expect(settled?.hideCount).toBe(7);
    expect(settled?.judgeResolved).toBe(true);
  });

  it('keeps a class pending after a failed lookup and settles it on the next sync by id', async () => {
    lookupMode = 'down';
    await table.sync(TRIAL);
    expect((await saved())?.enrichmentPending).toBe(true);

    // Nothing changed on the server, so the incremental fetch returns no class rows.
    changedClasses = [];
    lookupMode = 'ok';
    await table.sync(TRIAL);

    const settled = await saved();
    expect(settled?.enrichmentPending).toBeUndefined();
    expect(settled?.hideCount).toBe(7);
  });

  it('takes what the lookups gave after the attempt cap, so a lookup that never works cannot hold a class', async () => {
    lookupMode = 'down';
    await table.sync(TRIAL);
    changedClasses = [];
    for (let attempt = 2; attempt < SETTLE_ATTEMPT_CAP; attempt += 1) {
      await table.sync(TRIAL);
      expect((await saved())?.enrichmentPending).toBe(true);
    }
    await table.sync(TRIAL);

    expect((await saved())?.enrichmentPending).toBeUndefined();
  });

  it('does not settle a row that changed while its lookups were out', async () => {
    const syncing = table.sync(TRIAL);
    const answer = await nextHideCountCall();
    // Another tab's sync saved the class with a new level while this lookup was on the wire.
    const current = (await saved())!;
    await table.set(ID, { ...current, level: 'Advanced' }, false, undefined, 5);

    answer({ data: [{ class_id: ID, num_hides: 7 }], error: null });
    await syncing;

    const row = await saved();
    expect(row?.level).toBe('Advanced');
    expect(row?.hideCount).toBeUndefined();
    expect(row?.enrichmentPending).toBe(true);
  });

  it('keeps a class pending when only the judge lookup failed', async () => {
    lookupMode = 'ok';
    judgesDown = true;
    await table.sync(TRIAL);
    expect((await saved())?.enrichmentPending).toBe(true);

    judgesDown = false;
    changedClasses = [];
    await table.sync(TRIAL);
    expect((await saved())?.enrichmentPending).toBeUndefined();
  });

  it('never lets a late raw pending row undo a settled class', async () => {
    lookupMode = 'ok';
    await table.sync(TRIAL);
    const settled = (await saved())!;
    const resolve = (
      table as unknown as {
        resolveConflict: (a: typeof settled, b: typeof settled) => typeof settled;
      }
    ).resolveConflict.bind(table);

    const merged = resolve(settled, { ...settled, enrichmentPending: true, hideCount: undefined });

    expect(merged.enrichmentPending).toBeUndefined();
    expect(merged.hideCount).toBe(7);
  });

  it('enriches a class this device already holds before writing it, as before', async () => {
    lookupMode = 'ok';
    await table.sync(TRIAL);
    expect((await saved())?.enrichmentPending).toBeUndefined();

    changedClasses = [{ ...SERVER_CLASS, updated_at: '2026-10-27T12:05:00.000Z' }];
    lookupMode = 'hold';
    invalidateClassEnrichment();
    const syncing = table.sync(TRIAL);
    const answer = await nextHideCountCall();

    expect((await saved())?.enrichmentPending).toBeUndefined();
    answer({ data: [{ class_id: ID, num_hides: 7 }], error: null });
    await syncing;
  });
});
