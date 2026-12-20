/**
 * MYK9-3264: an incremental entries pull reads its page through `entry_results_delta` (the view's
 * own delta, built only for the entries that moved). A full sync, the flag off, a server without
 * the function and an unusable answer all read the view as before; a real server error fails the
 * pass like the view read's does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';
import { resetEntriesChangedSinceWarning } from './entriesChangedSince';
import { resetEntriesDeltaState } from './entriesDeltaRead';
import { features } from '@/config/features';
import { REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN as BUFFER } from '@myk9/replication';
import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@myk9/core';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const SHOW = 'show-1';
const ID = 'entry-1';
const VIEW = 'view_authenticated_entry_results_replication';
const DELTA = 'entry_results_delta';
const W = Date.UTC(2026, 11, 20, 12, 0, 0);
const iso = (ms: number) => new Date(ms).toISOString();

const seed = {
  id: ID,
  showId: SHOW,
  classId: 'class-1',
  dogId: 'dog-1',
  armband: '200',
  entryStatus: 'confirmed',
  resultStatus: 'pending',
} as ReplicatedEntry;

const serverRow = (id: string, updatedAt: string, resultStatus = 'qualified') => ({
  id,
  show_id: SHOW,
  class_id: 'class-1',
  dog_id: 'dog-1',
  armband: '200',
  entry_status: 'confirmed',
  result_status: resultStatus,
  version: 7,
  updated_at: updatedAt,
});

/** View reads of the delta page (`select('*')`); the coverage count selects `id` only. */
const viewSelects: unknown[][] = [];

function mockView(rows: Record<string, unknown>[], count = rows.length) {
  const chain: Record<string, unknown> = {};
  for (const step of ['select', 'gt', 'or', 'order', 'eq', 'range', 'in', 'abortSignal']) {
    chain[step] = vi.fn((...args: unknown[]) => {
      if (step === 'select') viewSelects.push(args);
      return chain;
    });
  }
  chain.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data: rows, error: null, count }).then(resolve);
  vi.mocked(supabase.from).mockReturnValue(chain as never);
}

type Answer = { data: unknown; error: { message: string; code?: string } | null };
const changedProbe: Answer = {
  data: { changed: true, server_now: iso(W + 120_000) },
  error: null,
};

/** The probe says "changed"; the delta function answers with `delta`, per call when a list. */
function mockRpc(delta: Answer | Answer[]) {
  const answers = Array.isArray(delta) ? [...delta] : null;
  vi.mocked(supabase.rpc).mockReset();
  vi.mocked(supabase.rpc).mockImplementation(((fn: string) => {
    const answer =
      fn === DELTA
        ? answers
          ? (answers.shift() ?? { data: [], error: null })
          : delta
        : changedProbe;
    const promise = Promise.resolve(answer) as Promise<Answer> & { abortSignal: () => unknown };
    promise.abortSignal = () => promise;
    return promise;
  }) as never);
}

const deltaCalls = () => vi.mocked(supabase.rpc).mock.calls.filter(([fn]) => fn === DELTA);
const pageReads = () => viewSelects.filter(args => args[0] === '*');

describe('entries incremental pull reads entry_results_delta (MYK9-3264)', () => {
  let table: ReplicatedEntriesTable;
  let deviceClock = W;

  async function pass(options: { forceFullSync?: boolean } = {}) {
    await table.updateSyncMetadata(
      { lastIncrementalSyncAt: W, lastFullSyncAt: W },
      { scopeValue: SHOW }
    );
    viewSelects.length = 0;
    return table.sync(SHOW, { forceFullSync: options.forceFullSync });
  }

  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    vi.mocked(logger.warn).mockClear();
    resetEntriesChangedSinceWarning();
    resetEntriesDeltaState();
    vi.spyOn(Date, 'now').mockImplementation(() => deviceClock);
    deviceClock = W;
    table = new ReplicatedEntriesTable();
    await table.clearCache();
    await table.batchSet([seed]);
    vi.mocked(supabase.from).mockReset();
    mockView([]);
    mockRpc({ data: [], error: null });
    // A show's first sync is full anyway (receipt-reference refresh).
    await pass({ forceFullSync: true });
  });

  afterEach(async () => {
    (features as { replicationEntryResultsDelta: boolean }).replicationEntryResultsDelta = true;
    vi.restoreAllMocks();
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('asks the delta function for the page and applies its rows, without reading the view', async () => {
    mockRpc({ data: [serverRow(ID, iso(W + 60_000))], error: null });
    const result = await pass();

    expect(result.success).toBe(true);
    expect(deltaCalls()).toEqual([
      [DELTA, { p_show_id: SHOW, p_since: iso(W - BUFFER), p_limit: 1000 }],
    ]);
    expect(pageReads()).toHaveLength(0);
    expect((await table.get(ID))?.resultStatus).toBe('qualified');
  });

  it('pages by the last row keyset when a page is full', async () => {
    const full = Array.from({ length: 1000 }, (_, i) =>
      serverRow(`entry-${String(i).padStart(4, '0')}`, iso(W + 60_000 + i))
    );
    mockRpc([
      { data: full, error: null },
      { data: [], error: null },
    ]);
    const result = await pass();

    expect(result.success).toBe(true);
    const last = full[999]!;
    expect(deltaCalls().map(([, args]) => args)).toEqual([
      { p_show_id: SHOW, p_since: iso(W - BUFFER), p_limit: 1000 },
      {
        p_show_id: SHOW,
        p_since: iso(W - BUFFER),
        p_after_updated_at: last.updated_at,
        p_after_id: last.id,
        p_limit: 1000,
      },
    ]);
    expect(pageReads()).toHaveLength(0);
  });

  it('a short delta page ends the read, and a fall back to the view starts its own page-length memory', async () => {
    // 600 rows from the function is a complete answer (its limit is 1000), not a server cap.
    const some = Array.from({ length: 600 }, (_, i) =>
      serverRow(`entry-${String(i).padStart(4, '0')}`, iso(W + 60_000 + i))
    );
    mockRpc([{ data: some, error: null }]);
    await pass();
    expect(deltaCalls()).toHaveLength(1);

    // One pass: a full delta page, then the function goes missing mid-pass and the view takes
    // over with a 700-row page then an empty one. The delta's 1000 must not count as an observed
    // view cap, or the 700-row view page would be taken for the last and the empty one never read.
    const full = Array.from({ length: 1000 }, (_, i) =>
      serverRow(`entry-a${String(i).padStart(4, '0')}`, iso(W + 70_000 + i))
    );
    mockRpc([
      { data: full, error: null },
      { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } },
    ]);
    const viewPages = [
      Array.from({ length: 700 }, (_, i) =>
        serverRow(`entry-b${String(i).padStart(4, '0')}`, iso(W + 80_000 + i))
      ),
      [],
    ];
    const chain: Record<string, unknown> = {};
    for (const step of ['select', 'gt', 'or', 'order', 'eq', 'range', 'in', 'abortSignal']) {
      chain[step] = vi.fn(() => chain);
    }
    chain.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: viewPages.shift() ?? [], error: null, count: 1 }).then(resolve);
    vi.mocked(supabase.from).mockReturnValue(chain as never);
    await pass();
    expect(viewPages).toHaveLength(0);
  });

  it('a full sync reads the view and never the delta function', async () => {
    mockView([serverRow(ID, iso(W + 60_000))]);
    await pass({ forceFullSync: true });

    expect(deltaCalls()).toHaveLength(0);
    expect(pageReads()).toHaveLength(1);
  });

  it('reads the view when the flag is off', async () => {
    (features as { replicationEntryResultsDelta: boolean }).replicationEntryResultsDelta = false;
    mockView([serverRow(ID, iso(W + 60_000))]);
    await pass();

    expect(deltaCalls()).toHaveLength(0);
    expect(pageReads()).toHaveLength(1);
    expect((await table.get(ID))?.resultStatus).toBe('qualified');
  });

  it('a server without the function reads the view this pass and applies its rows', async () => {
    mockRpc({
      data: null,
      error: {
        code: 'PGRST202',
        message: 'Could not find the function public.entry_results_delta',
      },
    });
    mockView([serverRow(ID, iso(W + 60_000))]);
    const result = await pass();

    expect(result.success).toBe(true);
    expect(deltaCalls()).toHaveLength(1);
    expect(pageReads()).toHaveLength(1);
    expect((await table.get(ID))?.resultStatus).toBe('qualified');
  });

  it('a server without the function is not asked again this session', async () => {
    mockRpc({
      data: null,
      error: { code: '42883', message: 'function public.entry_results_delta does not exist' },
    });
    mockView([], 1);
    await pass();
    expect(deltaCalls()).toHaveLength(1);

    mockRpc({ data: [], error: null });
    await pass();
    expect(deltaCalls()).toHaveLength(0);
    expect(pageReads()).toHaveLength(1);
  });

  it('an answer that is not a row array reads the view, and the next pass asks again', async () => {
    mockRpc({ data: { changed: true }, error: null });
    mockView([], 1);
    await pass();

    expect(deltaCalls()).toHaveLength(1);
    expect(pageReads()).toHaveLength(1);

    mockRpc({ data: [], error: null });
    await pass();
    expect(deltaCalls()).toHaveLength(1);
    expect(pageReads()).toHaveLength(0);
  });

  it('a real server error fails the pass like the view read, without a second read', async () => {
    mockRpc({
      data: null,
      error: { code: '57014', message: 'canceling statement due to statement timeout' },
    });
    const result = await pass();

    expect(result.success).toBe(false);
    expect(pageReads()).toHaveLength(0);
  });
});

// Keep the view name visible to readers grepping for what the delta replaces.
void VIEW;
