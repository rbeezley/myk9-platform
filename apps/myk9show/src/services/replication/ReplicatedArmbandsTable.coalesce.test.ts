import { describe, it, expect, vi } from 'vitest';
import { attendedScopeGrew } from './attendedShowsFilter';
import { ReplicatedArmbandsTable } from './ReplicatedArmbandsTable';

type RunSync = (
  forceFullSync: boolean,
  signal?: AbortSignal,
  changeProbe?: unknown
) => Promise<{ success: boolean }>;

function deferred() {
  let resolve!: (value: { success: boolean }) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<{ success: boolean }>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function tableWithRuns() {
  const table = new ReplicatedArmbandsTable();
  const runs: Array<ReturnType<typeof deferred>> = [];
  const runSync = vi.fn<RunSync>(() => {
    const d = deferred();
    runs.push(d);
    return d.promise;
  });
  (table as unknown as { runSync: RunSync }).runSync = runSync;
  return { table, runs, runSync };
}

vi.mock('./attendedShowsFilter', async importActual => ({
  ...(await importActual<typeof import('./attendedShowsFilter')>()),
  getAttendedShowsFilter: vi.fn().mockResolvedValue(null),
  attendedScopeGrew: vi.fn().mockReturnValue(false),
}));

describe('ReplicatedArmbandsTable plain sync coalescing (MYK9-3206)', () => {
  it('a burst of five plain syncs costs two runs, and the trailing run starts after the burst', async () => {
    const { table, runs, runSync } = tableWithRuns();
    const calls = Array.from({ length: 5 }, () => table.sync());
    expect(runSync).toHaveBeenCalledTimes(1);

    runs[0]!.resolve({ success: true });
    await vi.waitFor(() => expect(runSync).toHaveBeenCalledTimes(2));
    runs[1]!.resolve({ success: true });
    const results = await Promise.all(calls);

    expect(runSync).toHaveBeenCalledTimes(2);
    expect(results.slice(1).every(r => r.success)).toBe(true);
  });

  it('a lone sync runs once', async () => {
    const { table, runs, runSync } = tableWithRuns();
    const call = table.sync();
    runs[0]!.resolve({ success: true });
    await call;
    expect(runSync).toHaveBeenCalledTimes(1);
  });

  it('a sync after the run settled starts a fresh run', async () => {
    const { table, runs, runSync } = tableWithRuns();
    const first = table.sync();
    runs[0]!.resolve({ success: true });
    await first;
    const second = table.sync();
    expect(runSync).toHaveBeenCalledTimes(2);
    runs[1]!.resolve({ success: true });
    await second;
  });

  it('a failed run still lets callers that arrived meanwhile run their own', async () => {
    const { table, runs, runSync } = tableWithRuns();
    const first = table.sync();
    const second = table.sync();
    runs[0]!.resolve({ success: false });
    expect((await first).success).toBe(false);
    await vi.waitFor(() => expect(runSync).toHaveBeenCalledTimes(2));
    runs[1]!.resolve({ success: true });
    expect((await second).success).toBe(true);
  });

  it('a sync with a signal or a forced full pass is never shared', async () => {
    const { table, runs, runSync } = tableWithRuns();
    const plain = table.sync();
    const withSignal = table.sync('', { signal: new AbortController().signal });
    const forced = table.sync('', { forceFullSync: true });
    expect(runSync).toHaveBeenCalledTimes(3);
    expect(runSync).toHaveBeenNthCalledWith(1, false);
    expect(runSync.mock.calls[2]![0]).toBe(true);
    runs.forEach(r => r.resolve({ success: true }));
    await Promise.all([plain, withSignal, forced]);
  });

  it('a run that rejects does not stop the trailing run from starting', async () => {
    const { table, runs, runSync } = tableWithRuns();
    const first = table.sync().catch(() => 'rejected');
    const second = table.sync();
    runs[0]!.reject(new Error('network down'));
    expect(await first).toBe('rejected');
    await vi.waitFor(() => expect(runSync).toHaveBeenCalledTimes(2));
    runs[1]!.resolve({ success: true });
    expect((await second).success).toBe(true);
  });

  it('a sync with a change probe is never shared', async () => {
    const { table, runs, runSync } = tableWithRuns();
    const plain = table.sync();
    const probed = table.sync('', { changeProbe: { changed: true } as never });
    expect(runSync).toHaveBeenCalledTimes(2);
    expect(runSync.mock.calls[1]![2]).toEqual({ changed: true });
    runs.forEach(r => r.resolve({ success: true }));
    await Promise.all([plain, probed]);
  });
});

describe('ReplicatedArmbandsTable.syncUnlessFresh (MYK9-3206)', () => {
  it('skips the sync when one succeeded recently and the attended set has not grown', async () => {
    const { table, runSync } = tableWithRuns();
    (table as unknown as { lastSuccessAt: number }).lastSuccessAt = Date.now();
    expect((await table.syncUnlessFresh(60_000)).success).toBe(true);
    expect(runSync).not.toHaveBeenCalled();
  });

  it('syncs when the last success is older than the window', async () => {
    const { table, runs, runSync } = tableWithRuns();
    (table as unknown as { lastSuccessAt: number }).lastSuccessAt = Date.now() - 120_000;
    const call = table.syncUnlessFresh(60_000);
    await vi.waitFor(() => expect(runSync).toHaveBeenCalledTimes(1));
    runs[0]!.resolve({ success: true });
    await call;
  });

  it('syncs when the attended set grew, however recent the last success', async () => {
    const { table, runs, runSync } = tableWithRuns();
    (table as unknown as { lastSuccessAt: number }).lastSuccessAt = Date.now();
    vi.mocked(attendedScopeGrew).mockReturnValueOnce(true);
    const call = table.syncUnlessFresh(60_000);
    await vi.waitFor(() => expect(runSync).toHaveBeenCalledTimes(1));
    runs[0]!.resolve({ success: true });
    await call;
  });
});
