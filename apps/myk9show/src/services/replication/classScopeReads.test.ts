import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Call {
  select: string;
  head: boolean;
  filters: Array<[string, unknown]>;
  signal?: AbortSignal;
}

const calls: Call[] = [];
let gate: Promise<void> = Promise.resolve();
let classRows: Array<{ id: string; trial_id: string; updated_at: string }> = [];

vi.mock('@/services/database/supabaseClient', () => {
  const builder = (call: Call) => {
    const result = () => {
      const eq = call.filters.find(([k]) => k === 'eq:trial_id')?.[1];
      const inIds = call.filters.find(([k]) => k === 'in:trial_id')?.[1] as string[] | undefined;
      const gt = call.filters.find(([k]) => k === 'gt:updated_at')?.[1] as string | undefined;
      const cursor = call.filters.find(([k]) => k === 'gt:id')?.[1] as string | undefined;
      let rows = classRows.filter(
        r => (eq ? r.trial_id === eq : true) && (inIds ? inIds.includes(r.trial_id) : true)
      );
      if (gt) rows = rows.filter(r => Date.parse(r.updated_at) > Date.parse(gt));
      rows = [...rows].sort((a, b) => a.id.localeCompare(b.id));
      if (cursor) rows = rows.filter(r => r.id > cursor);
      return call.head ? { count: rows.length, error: null } : { data: rows, error: null };
    };
    const chain: Record<string, unknown> = {};
    for (const op of ['eq', 'in', 'gt']) {
      chain[op] = (column: string, value: unknown) => {
        call.filters.push([`${op}:${column}`, value]);
        return chain;
      };
    }
    chain.order = () => chain;
    chain.or = () => chain;
    chain.abortSignal = (signal: AbortSignal) => {
      call.signal = signal;
      return chain;
    };
    chain.range = () => gate.then(result);
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve);
    return chain;
  };
  return {
    supabase: {
      from: () => ({
        select: (select: string, options?: { head?: boolean }) => {
          const call: Call = { select, head: options?.head === true, filters: [] };
          calls.push(call);
          return builder(call);
        },
      }),
    },
  };
});

import { createClassScopeReads } from './classScopeReads';
import { WINDOW_BATCH_MS } from './windowBatcher';

const at = (id: string, trial: string, iso: string) => ({ id, trial_id: trial, updated_at: iso });

describe('createClassScopeReads', () => {
  beforeEach(() => {
    calls.length = 0;
    gate = Promise.resolve();
    vi.useFakeTimers();
    classRows = [
      at('c1', 't1', '2026-01-01T00:00:00.000Z'),
      at('c2', 't1', '2026-01-03T00:00:00.000Z'),
      at('c3', 't2', '2026-01-02T00:00:00.000Z'),
      at('c4', 't3', '2026-01-04T00:00:00.000Z'),
    ];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends a lone pass the single-trial requests it always sent', async () => {
    const reads = createClassScopeReads(
      () => false,
      () => 'id, trial_id, updated_at'
    );
    expect(await reads.count('t1')).toBe(2);
    expect((await reads.rows('t1', 0)).map(r => r.id)).toEqual(['c1', 'c2']);
    // The head count, then a page and the empty page that proves the end: all one trial.
    expect(calls.map(c => c.head)).toEqual([true, false, false]);
    expect(calls.every(c => c.filters.some(([k, v]) => k === 'eq:trial_id' && v === 't1'))).toBe(
      true
    );
  });

  it('counts passes that run together with one read, per trial', async () => {
    const reads = createClassScopeReads(
      () => true,
      () => 'id, trial_id, updated_at'
    );
    const counts = Promise.all([reads.count('t1'), reads.count('t2'), reads.count('t4')]);
    await vi.advanceTimersByTimeAsync(WINDOW_BATCH_MS);
    expect(await counts).toEqual([2, 1, 0]);
    expect(calls.filter(c => c.head)).toHaveLength(0);
    expect(calls.filter(c => c.filters.some(([k]) => k === 'in:trial_id'))).toHaveLength(2);
  });

  it('reads the trials of passes that run together once, each keeping its own newer rows', async () => {
    const reads = createClassScopeReads(
      () => true,
      () => 'id, trial_id, updated_at'
    );
    const since = Date.parse('2026-01-02T00:00:00.000Z');
    const answers = Promise.all([
      reads.rows('t1', 0),
      reads.rows('t1', since),
      reads.rows('t2', since),
    ]);
    await vi.advanceTimersByTimeAsync(WINDOW_BATCH_MS);
    const [cold, warm, other] = await answers;
    expect(cold.map(r => r.id)).toEqual(['c1', 'c2']);
    expect(warm.map(r => r.id)).toEqual(['c2']);
    expect(other.map(r => r.id)).toEqual(['c3']);
    const reads1 = calls.filter(c => !c.head);
    // one page and the empty page that proves the end
    expect(reads1).toHaveLength(2);
    expect(reads1.every(c => c.filters.some(([k]) => k === 'in:trial_id'))).toBe(true);
  });

  it('lets one pass stop waiting without cancelling the shared read', async () => {
    const reads = createClassScopeReads(
      () => true,
      () => 'id, trial_id, updated_at'
    );
    const controller = new AbortController();
    const stopped = reads.count('t1', controller.signal).catch(error => error);
    const kept = reads.count('t2');
    controller.abort(new Error('cancelled'));
    await vi.advanceTimersByTimeAsync(WINDOW_BATCH_MS);
    expect(await stopped).toBeInstanceOf(Error);
    expect(await kept).toBe(1);
  });

  it('starts nothing for a pass whose signal already aborted', async () => {
    const reads = createClassScopeReads(
      () => true,
      () => 'id, trial_id, updated_at'
    );
    const controller = new AbortController();
    controller.abort(new Error('gone'));
    await expect(reads.count('t1', controller.signal)).rejects.toThrow('gone');
    await expect(reads.rows('t1', 0, controller.signal)).rejects.toThrow('gone');
    await vi.advanceTimersByTimeAsync(WINDOW_BATCH_MS);
    expect(calls).toHaveLength(0);
  });

  it('leaves a pass that aborted while waiting out of the shared read', async () => {
    const reads = createClassScopeReads(
      () => true,
      () => 'id, trial_id, updated_at'
    );
    const controller = new AbortController();
    const gone = reads.rows('t1', 0, controller.signal).catch(error => error);
    const kept = reads.rows('t2', 0);
    controller.abort(new Error('gone'));
    await vi.advanceTimersByTimeAsync(WINDOW_BATCH_MS);
    expect(await gone).toBeInstanceOf(Error);
    expect((await kept).map(r => r.id)).toEqual(['c3']);
    // Only the surviving pass's trial was asked for: one lone single-trial read.
    expect(calls.every(c => c.filters.some(([k, v]) => k === 'eq:trial_id' && v === 't2'))).toBe(
      true
    );
  });

  it('cancels the shared read only once every pass waiting on it has aborted', async () => {
    const reads = createClassScopeReads(
      () => true,
      () => 'id, trial_id, updated_at'
    );
    let release: () => void = () => {};
    gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const first = new AbortController();
    const second = new AbortController();
    const answers = Promise.allSettled([
      reads.count('t1', first.signal),
      reads.count('t2', second.signal),
    ]);
    await vi.advanceTimersByTimeAsync(WINDOW_BATCH_MS);
    const shared = calls.find(c => c.filters.some(([k]) => k === 'in:trial_id'));
    expect(shared?.signal).toBeDefined();
    first.abort(new Error('first gone'));
    expect(shared!.signal!.aborted).toBe(false);
    second.abort(new Error('second gone'));
    expect(shared!.signal!.aborted).toBe(true);
    release();
    const [one, two] = await answers;
    expect(one.status).toBe('rejected');
    expect(two.status).toBe('rejected');
  });
});
