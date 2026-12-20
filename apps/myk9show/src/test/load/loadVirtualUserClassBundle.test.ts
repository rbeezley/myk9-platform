import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BARRIER_MS } from '@/services/replication/classBundleRendezvous';
import { LoadVirtualUser } from './loadVirtualUser';

/**
 * MYK9-3244: with the class bundle on (`VITE_CLASS_BUNDLE=true`, the rehearsal's `class_bundle`
 * input), a reader's first download of trials and classes goes through `replication_class_bundle`
 * as the app's does: two calls, no per-table read and no enrichment reads. Later passes read per
 * table, and a failed bundle falls back to the per-table reads.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const BUNDLE_ROWS = {
  bundle_version: 1,
  trials: [{ id: 't1', show_id: 's1', updated_at: '2026-12-01T00:00:00Z' }],
  classes: [
    {
      id: 'c1',
      trial_id: 't1',
      element: 'Interior',
      level: 'Novice',
      section: null,
      updated_at: '2026-12-01T00:00:00Z',
      judge_assignments: [],
    },
  ],
  lookups: { trials: [{ id: 't1', show_id: 's1', registry_id: 'AKC' }] },
};

type Stage = 'answers' | 'fails' | 'too_large';

function reader(
  bundle: Stage | { counts: Stage; rows: Stage },
  options: { rowsDelayMs?: number; trialsCountDelayMs?: number; assignments?: unknown[] } = {}
) {
  const stages = typeof bundle === 'string' ? { counts: bundle, rows: bundle } : bundle;
  const paths: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input : input.url
    );
    const path = url.pathname.replace('/rest/v1/', '');
    const head = init?.method === 'HEAD';
    paths.push(head ? `${path} (count)` : path);
    if (path === 'rpc/replication_class_bundle') {
      const mode = JSON.parse(String(init?.body ?? '{}')).p_mode as 'counts' | 'rows';
      const stage = stages[mode];
      if (mode === 'rows' && options.rowsDelayMs) {
        await new Promise(resolve => setTimeout(resolve, options.rowsDelayMs));
      }
      if (stage === 'fails') return json({ message: 'not found' }, 404);
      if (stage === 'too_large') return json({ bundle_version: 1, too_large: true });
      return json(
        mode === 'counts' ? { bundle_version: 1, counts: { trials: 1, classes: 1 } } : BUNDLE_ROWS
      );
    }
    if (path === 'judge_assignments' && !head) return json(options.assignments ?? []);
    if (path === 'trials' && head && options.trialsCountDelayMs) {
      await new Promise(resolve => setTimeout(resolve, options.trialsCountDelayMs));
    }
    return json([]);
  }) as unknown as typeof fetch;
  const user = new LoadVirtualUser(
    {
      supabaseUrl: 'https://fixture.supabase.co',
      anonKey: 'anon',
      accessToken: 'token',
      role: 'secretary',
      fetchImpl,
    },
    'id,updated_at'
  );
  return { user, paths };
}

const tableReads = (paths: string[]) => paths.filter(p => p === 'trials' || p === 'classes');
const tableCounts = (paths: string[]) =>
  paths.filter(p => p === 'trials (count)' || p === 'classes (count)');
const bundleCalls = (paths: string[]) =>
  paths.filter(p => p === 'rpc/replication_class_bundle').length;

describe('reader class bundle (MYK9-3244)', () => {
  const before = process.env.VITE_CLASS_BUNDLE;
  beforeEach(() => {
    process.env.VITE_CLASS_BUNDLE = 'true';
  });
  afterEach(() => {
    if (before === undefined) delete process.env.VITE_CLASS_BUNDLE;
    else process.env.VITE_CLASS_BUNDLE = before;
  });

  it('downloads trials and classes through two bundle calls, then reads per table', async () => {
    const { user, paths } = reader('answers');
    const first = await user.syncOnce();

    expect(bundleCalls(paths)).toBe(2);
    expect(tableReads(paths)).toEqual([]);
    expect(first.rows).toBeGreaterThanOrEqual(2);

    paths.length = 0;
    await user.syncOnce();
    expect(bundleCalls(paths)).toBe(0);
    expect(tableReads(paths).sort()).toEqual(expect.arrayContaining(['classes', 'trials']));
  });

  it('reads each table for itself when the bundle fails, and never retries it', async () => {
    const { user, paths } = reader('fails');
    await user.syncOnce();

    expect(bundleCalls(paths)).toBe(2);
    expect(tableCounts(paths).sort()).toEqual(['classes (count)', 'trials (count)']);
    expect(tableReads(paths)).toEqual(expect.arrayContaining(['trials', 'classes']));

    // The per-table download finished, so the next poll never retries the bundle.
    paths.length = 0;
    await user.syncOnce();
    expect(bundleCalls(paths)).toBe(0);
  });

  it('keeps the bundled counts when only the rows are too large', async () => {
    const { user, paths } = reader({ counts: 'answers', rows: 'too_large' });
    await user.syncOnce();

    expect(bundleCalls(paths)).toBe(2);
    expect(tableCounts(paths)).toEqual([]);
    expect(tableReads(paths)).toEqual(expect.arrayContaining(['trials', 'classes']));
  });

  it('still bundles the rows when only the counts call fails', async () => {
    const { user, paths } = reader({ counts: 'fails', rows: 'answers' });
    await user.syncOnce();

    expect(bundleCalls(paths)).toBe(2);
    expect(tableCounts(paths).sort()).toEqual(['classes (count)', 'trials (count)']);
    expect(tableReads(paths)).toEqual([]);
  });

  it('reads rows per table when the passes reach the rows stage too far apart', async () => {
    // The counts call fails and the trials HEAD count is slow, so the classes pass waits alone
    // at the rows meeting past the app's barrier, as a phone under load would.
    const { user, paths } = reader(
      { counts: 'fails', rows: 'answers' },
      { trialsCountDelayMs: BARRIER_MS + 300 }
    );
    await user.syncOnce();

    expect(bundleCalls(paths)).toBe(1);
    expect(tableReads(paths)).toEqual(expect.arrayContaining(['trials', 'classes']));
  });

  it('enriches with its own reads when an invalidation lands during the rows call', async () => {
    const assignments = [{ id: 'a1', updated_at: '2026-12-01T00:00:00Z', show_id: 's1' }];
    const { user, paths } = reader('answers', { rowsDelayMs: 30, assignments });
    await user.syncOnce();

    expect(bundleCalls(paths)).toBe(2);
    // The lookups were read under an older generation: the classes are enriched as a per-table
    // download would be, starting with the trials lookup.
    expect(paths.filter(p => p === 'trials')).toHaveLength(1);
  });

  it('never calls the bundle with it off', async () => {
    process.env.VITE_CLASS_BUNDLE = 'false';
    const { user, paths } = reader('answers');
    await user.syncOnce();

    expect(bundleCalls(paths)).toBe(0);
    expect(tableReads(paths)).toEqual(expect.arrayContaining(['trials', 'classes']));
  });
});
