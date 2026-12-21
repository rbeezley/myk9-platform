import { afterEach, describe, expect, it, vi } from 'vitest';
import { startLoadPlatformSampler } from './loadPlatformSampler';
import { METRICS_ATTEMPT_TIMEOUT_MS, PLATFORM_BASELINE_LEAD_MS } from './loadPlatformWindow';

const psql = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async () => {
  const { fakePsqlSessionSpawn } = await import('./loadPlatformPsqlSession.fake');
  const execFile = Object.assign(vi.fn(), { [Symbol.for('nodejs.util.promisify.custom')]: psql });
  const spawn = fakePsqlSessionSpawn(psql);
  return { execFile, spawn, default: { execFile, spawn } };
});

const testEnv: NodeJS.ProcessEnv = {
  SUPABASE_DB_URL: 'postgresql://postgres:test@localhost/postgres',
  LOAD_TEST_SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst',
  SUPABASE_SERVICE_ROLE_KEY: 'test-key',
};

function counters(value: number) {
  return new Response(
    [
      `node_cpu_seconds_total{cpu="0",mode="idle"} ${value}`,
      `node_cpu_seconds_total{cpu="0",mode="user"} ${value}`,
      `node_disk_io_time_seconds_total{device="disk0"} ${value}`,
    ].join('\n')
  );
}

/** Counters that advance on every read, as a live instance's do. */
function advancingCounters(start: number) {
  let value = start;
  return async () => counters((value += 10));
}

function mockSamples() {
  psql.mockImplementation(async (_command, args: string[]) => ({
    stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
  }));
  vi.stubGlobal('fetch', vi.fn(advancingCounters(100)));
}

describe('platform baseline before the load barrier (MYK9-2900)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('gives the baseline room for a timed-out Metrics API attempt and its retry', () => {
    expect(PLATFORM_BASELINE_LEAD_MS).toBeGreaterThan(2 * METRICS_ATTEMPT_TIMEOUT_MS);
  });

  it('takes no connection or resource samples before the barrier', async () => {
    vi.useFakeTimers();
    mockSamples();
    const loadStartAtMs = Date.now() + PLATFORM_BASELINE_LEAD_MS;
    const sampler = await startLoadPlatformSampler(testEnv, 60, { loadStartAtMs });
    const connectionProbes = () =>
      psql.mock.calls.filter(([, args]) => args.at(-1)?.includes('pg_stat_activity')).length;

    await vi.advanceTimersByTimeAsync(PLATFORM_BASELINE_LEAD_MS - 1);
    expect(connectionProbes()).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(connectionProbes()).toBe(1);
    await sampler.stop();
  });

  it('counts coverage only from the barrier, not the baseline or the lead', async () => {
    vi.useFakeTimers();
    mockSamples();
    const loadStartAtMs = Date.now() + PLATFORM_BASELINE_LEAD_MS;
    const sampler = await startLoadPlatformSampler(testEnv, 60, { loadStartAtMs });
    await vi.advanceTimersByTimeAsync(PLATFORM_BASELINE_LEAD_MS + 2_000);
    const result = await sampler.stop();

    // Only the closing resource sample happened inside the window; the baseline
    // read is not one of the attempts.
    expect(result.resourceSampling).toMatchObject({ attempts: 1, succeeded: 1 });
    expect(result.connectionSampling?.attempts).toBe(3);
  });

  it('re-bases the resource diff at the barrier so the idle lead is not averaged in', async () => {
    vi.useFakeTimers();
    mockSamples();
    const loadStartAtMs = Date.now() + PLATFORM_BASELINE_LEAD_MS;
    const sampler = await startLoadPlatformSampler(testEnv, 60, { loadStartAtMs });
    await vi.advanceTimersByTimeAsync(PLATFORM_BASELINE_LEAD_MS + 60_000);
    const result = await sampler.stop();

    expect(result.resourceSeries?.[0]?.intervalSeconds).toBe(60);
    expect(result.resourceSampling).toMatchObject({ attempts: 2, succeeded: 2 });
  });

  it('reports the opening interval as missed when the barrier read fails', async () => {
    vi.useFakeTimers();
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    const transient = () => Object.assign(new Error('x'), { name: 'TypeError' });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(counters(100))
        .mockRejectedValueOnce(transient())
        .mockRejectedValueOnce(transient())
        .mockImplementation(advancingCounters(130))
    );
    const loadStartAtMs = Date.now() + PLATFORM_BASELINE_LEAD_MS;
    const sampler = await startLoadPlatformSampler(testEnv, 60, { loadStartAtMs });
    await vi.advanceTimersByTimeAsync(PLATFORM_BASELINE_LEAD_MS + 60_000);
    const result = await sampler.stop();

    // The first interval spans pre-load idle time, so it is a missed sample, not a peak.
    expect(result.resourceSampling).toMatchObject({
      attempts: 2,
      succeeded: 1,
      failures: [{ kind: 'transport', count: 1 }],
    });
    expect(result.resourceSeries?.[0]?.intervalSeconds).not.toBe(
      60 + PLATFORM_BASELINE_LEAD_MS / 1_000
    );
    expect(result.resourceSeries?.every(sample => sample.intervalSeconds <= 60)).toBe(true);
  });

  it("keeps the barrier read's own error class on the missed opening interval", async () => {
    vi.useFakeTimers();
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(counters(100))
        .mockResolvedValueOnce(new Response('x', { status: 503 }))
        .mockResolvedValueOnce(new Response('x', { status: 503 }))
        .mockImplementation(advancingCounters(130))
    );
    const loadStartAtMs = Date.now() + PLATFORM_BASELINE_LEAD_MS;
    const sampler = await startLoadPlatformSampler(testEnv, 60, { loadStartAtMs });
    await vi.advanceTimersByTimeAsync(PLATFORM_BASELINE_LEAD_MS + 60_000);
    const result = await sampler.stop();

    expect(result.resourceSampling?.failures).toEqual([{ kind: 'http', status: 503, count: 1 }]);
  });

  it('opens the scheduled-write window at the barrier, not at the baseline', async () => {
    vi.useFakeTimers();
    mockSamples();
    const loadStartAtMs = Date.now() + PLATFORM_BASELINE_LEAD_MS;
    const sampler = await startLoadPlatformSampler(
      { ...testEnv, LOAD_TEST_CAPTURE_WRITE_ACTIVITY: 'true' },
      60,
      { loadStartAtMs }
    );
    const scheduledSql = psql.mock.calls
      .map(([, args]) => args.at(-1) as string)
      .find(sql => sql.includes('cron.job_run_details'));
    expect(scheduledSql).toContain(new Date(loadStartAtMs).toISOString());
    await sampler.stop();
  });

  it('reports no samples when stopped before the barrier', async () => {
    vi.useFakeTimers();
    mockSamples();
    const sampler = await startLoadPlatformSampler(testEnv, 60, {
      loadStartAtMs: Date.now() + PLATFORM_BASELINE_LEAD_MS,
    });
    const result = await sampler.stop();

    expect(result.resourceSampling).toMatchObject({ attempts: 0, succeeded: 0 });
    expect(result.connectionSampling).toMatchObject({ attempts: 0, succeeded: 0 });
  });

  it('keeps the baseline as a counted sample when load starts with the sampler', async () => {
    mockSamples();
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    const result = await sampler.stop();
    expect(result.resourceSampling).toMatchObject({ attempts: 2, succeeded: 2 });
  });

  it('records unchanged counters as a lost sample, never a healthy one (MYK9-3223)', async () => {
    // Time must pass, or the interval is 0 s and the series is n/a for that reason alone.
    vi.useFakeTimers();
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => counters(100))
    );
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(30_000);
    const result = await sampler.stop();

    expect(result.resourceSeries?.at(-1)?.intervalSeconds).toBe(30);
    expect(result.resourceSampling).toMatchObject({
      attempts: 2,
      succeeded: 1,
      failures: [{ kind: 'stale-counters', count: 1 }],
    });
    expect(result.pressureSummary?.staleSamples).toBe(1);
    // n/a in the series, so it cannot dilute the IO mean or the peaks.
    expect(Number.isNaN(result.resourceSeries?.at(-1)?.cpuPercent)).toBe(true);
    expect(Number.isNaN(result.resourceSeries?.at(-1)?.ioPercent)).toBe(true);
  });

  it('re-reads a stale answer once, later in the same slot, before counting it lost (MYK9-3258)', async () => {
    vi.useFakeTimers();
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    const request = vi
      .fn()
      .mockImplementationOnce(async () => counters(100)) // baseline
      .mockImplementationOnce(async () => counters(100)) // stale: nothing moved
      .mockImplementation(advancingCounters(100));
    vi.stubGlobal('fetch', request);
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(60_000); // stale read
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(15_000); // the re-read
    expect(request).toHaveBeenCalledTimes(3);
    const result = await sampler.stop();

    // Baseline, the rescued slot and the stop-time read: every attempt landed.
    expect(result.resourceSampling).toMatchObject({ attempts: 3, succeeded: 3, failures: [] });
    expect(result.resourceSampling?.staleRereads).toBe(1);
    expect(result.resourceSampling?.retried).toBe(0);
    expect(result.pressureSummary?.staleSamples).toBe(0);
    // The rescued sample spans from the baseline to the re-read, 15 s into its slot.
    expect(result.resourceSeries?.[0]?.intervalSeconds).toBe(75);
  });

  it('keeps a stale answer lost when its re-read fails, and never re-reads at stop', async () => {
    vi.useFakeTimers();
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    const request = vi
      .fn()
      .mockImplementationOnce(async () => counters(100)) // baseline
      .mockImplementationOnce(async () => counters(100)) // stale
      .mockImplementationOnce(async () => new Response('', { status: 400 })) // re-read fails
      .mockImplementationOnce(async () => counters(100)); // stop-time read: stale again
    vi.stubGlobal('fetch', request);
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(75_000);
    const result = await sampler.stop();

    // Baseline, slot, stop: no fifth call, because stop does not wait to re-read.
    expect(request).toHaveBeenCalledTimes(4);
    expect(result.resourceSampling).toMatchObject({
      attempts: 3,
      succeeded: 1,
      staleRereads: 1,
      failures: [{ kind: 'stale-counters', count: 2 }],
    });
  });

  it('measures the read after a stale one over the whole stretch, flagged as a gap', async () => {
    vi.useFakeTimers();
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    const live = advancingCounters(100);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementationOnce(async () => counters(100)) // baseline
        .mockImplementationOnce(async () => counters(100)) // stale: nothing moved
        .mockImplementationOnce(async () => counters(100)) // its re-read 15 s later: still stale
        .mockImplementation(live)
    );
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(60_000); // stale read
    await vi.advanceTimersByTimeAsync(60_000); // recovery read
    const result = await sampler.stop();

    const recovered = result.pressureSeries?.find(sample => !sample.flags.includes('stale-cpu'));
    expect(recovered?.intervalSeconds).toBe(120);
    expect(recovered?.flags).toContain('gap');
  });
});
