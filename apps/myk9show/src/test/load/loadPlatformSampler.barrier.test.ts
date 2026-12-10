import { afterEach, describe, expect, it, vi } from 'vitest';
import { startLoadPlatformSampler } from './loadPlatformSampler';
import { METRICS_ATTEMPT_TIMEOUT_MS, PLATFORM_BASELINE_LEAD_MS } from './loadPlatformWindow';

const psql = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => {
  const execFile = Object.assign(vi.fn(), { [Symbol.for('nodejs.util.promisify.custom')]: psql });
  return { execFile, default: { execFile } };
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

function mockSamples() {
  psql.mockImplementation(async (_command, args: string[]) => ({
    stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => counters(100))
  );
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
});
