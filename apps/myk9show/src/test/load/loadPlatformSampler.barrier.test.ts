import { afterEach, describe, expect, it, vi } from 'vitest';
import { startLoadPlatformSampler } from './loadPlatformSampler';
import { fakeMetricsApi } from './loadPlatformMetricsApi.fake';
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

function mockSamples() {
  psql.mockImplementation(async (_command, args: string[]) => ({
    stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
  }));
  vi.stubGlobal('fetch', vi.fn(fakeMetricsApi()));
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

    // Two seconds of load hold one slot and no new scrape.
    expect(result.resourceSampling).toMatchObject({ attempts: 1, succeeded: 0 });
    expect(result.connectionSampling?.attempts).toBe(3);
  });

  it('re-bases the resource diff at the barrier so the idle lead is not averaged in', async () => {
    vi.useFakeTimers();
    mockSamples();
    const loadStartAtMs = Date.now() + PLATFORM_BASELINE_LEAD_MS;
    const sampler = await startLoadPlatformSampler(testEnv, 60, { loadStartAtMs });
    await vi.advanceTimersByTimeAsync(PLATFORM_BASELINE_LEAD_MS + 600_000);
    const result = await sampler.stop();

    expect(result.resourceSeries?.every(sample => sample.intervalSeconds === 60)).toBe(true);
    expect(result.resourceSampling).toMatchObject({ attempts: 10, succeeded: 9 });
  });

  it.each([
    ['transport', () => Promise.reject(Object.assign(new Error('x'), { name: 'TypeError' })), {}],
    ['http', () => Promise.resolve(new Response('x', { status: 503 })), { status: 503 }],
  ] as const)(
    'leaves the opening stretch unmeasured when the barrier read fails (%s)',
    async (kind, fail, detail) => {
      vi.useFakeTimers();
      mockSamples();
      const live = fakeMetricsApi();
      vi.stubGlobal(
        'fetch',
        vi
          .fn(live)
          .mockImplementationOnce(live)
          .mockImplementationOnce(fail)
          .mockImplementationOnce(fail)
      );
      const loadStartAtMs = Date.now() + PLATFORM_BASELINE_LEAD_MS;
      const sampler = await startLoadPlatformSampler(testEnv, 60, { loadStartAtMs });
      await vi.advanceTimersByTimeAsync(PLATFORM_BASELINE_LEAD_MS + 240_000);
      const result = await sampler.stop();

      // The first new scrape only re-bases: it would have averaged in the idle lead.
      expect(result.resourceSampling?.failures).toEqual([{ kind, ...detail, count: 1 }]);
      expect(result.resourceSeries?.every(sample => sample.intervalSeconds === 60)).toBe(true);
      // Five scrapes are new after the barrier; the first of them only re-bases.
      expect(result.resourceSeries).toHaveLength(4);
      expect(result.resourceSampling?.succeeded).toBeLessThan(5);
    }
  );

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
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('records memory and swap as they were before load', async () => {
    vi.useFakeTimers();
    mockSamples();
    const beforeMs = Date.now();
    const sampler = await startLoadPlatformSampler(testEnv, 60, {
      loadStartAtMs: beforeMs + PLATFORM_BASELINE_LEAD_MS,
    });
    const result = await sampler.stop();

    expect(result.preLoadMemory).toEqual({
      atMs: beforeMs,
      memAvailableMb: 256,
      memCommittedMb: null,
      swapUsedMb: 400,
    });
  });
});

describe('a Metrics API that refreshes once a minute (MYK9-3353)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  async function sampleFor(durationMs: number, api: Parameters<typeof fakeMetricsApi>[0]) {
    vi.useFakeTimers();
    mockSamples();
    vi.stubGlobal('fetch', vi.fn(fakeMetricsApi(api)));
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(durationMs);
    return sampler.stop();
  }

  // Run 50942893456 read once a minute and lost 4 of 13 to a refresh a little
  // off that beat, with every answer arriving in under half a second.
  it.each([55_000, 60_000, 67_000, 75_000])(
    'loses nothing when the refresh takes %i ms',
    async refreshMs => {
      const result = await sampleFor(750_000, { refreshMs });

      expect(result.resourceSampling).toMatchObject({ attempts: 13, failures: [] });
      expect(result.resourceSampling?.succeeded).toBeGreaterThanOrEqual(11);
      expect(result.peakCpuPercent).toBe(50);
      // The interval is the time between scrapes, not between the reads that saw them.
      expect(result.resourceSeries?.[1]?.intervalSeconds).toBe(refreshMs / 1_000);
      expect(result.peakIoPercent).toBeCloseTo(10);
    }
  );

  it('does not count an outage it could not see into as measured', async () => {
    const result = await sampleFor(750_000, { outage: { fromMs: 200_000, toMs: 560_000 } });

    expect(result.resourceSampling?.succeeded).toBeLessThan(10);
    expect(result.resourceCoveragePercent).toBeLessThan(80);
    expect(result.resourceSampling?.longestGapMs).toBeGreaterThanOrEqual(360_000);
    expect(result.resourceSampling?.failures[0]?.kind).toBe('timeout');
    // The counters are cumulative, so the average over the outage still lands.
    expect(result.pressureSeries?.some(sample => sample.flags.includes('gap'))).toBe(true);
  });

  it('does not count the stretch around a restart as measured', async () => {
    vi.useFakeTimers();
    mockSamples();
    const live = fakeMetricsApi();
    let restarted = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!restarted) return live();
        return new Response(
          'node_cpu_seconds_total{cpu="0",mode="idle"} 1\nnode_disk_io_time_seconds_total{device="disk0"} 1'
        );
      })
    );
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(45_000);
    restarted = true;
    await vi.advanceTimersByTimeAsync(15_000);
    const result = await sampler.stop();

    expect(result.resourceSampling).toMatchObject({ attempts: 1, succeeded: 0 });
  });

  it('never credits counters that stopped moving', async () => {
    const result = await sampleFor(300_000, { refreshMs: 3_600_000 });

    expect(result.resourceSampling).toMatchObject({ attempts: 5, succeeded: 0 });
    expect(result.resourceSeries).toEqual([]);
    expect(Number.isNaN(result.peakCpuPercent)).toBe(true);
  });
});
