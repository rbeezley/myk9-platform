import { afterEach, describe, expect, it, vi } from 'vitest';
import { startLoadPlatformSampler } from './loadPlatformSampler';

// MYK9-3013: how the sampler reports and survives a failed startup baseline.
const psql = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async () => {
  const { fakePsqlSessionSpawn } = await import('./loadPlatformPsqlSession.fake');
  const execFile = Object.assign(vi.fn(), { [Symbol.for('nodejs.util.promisify.custom')]: psql });
  const spawn = fakePsqlSessionSpawn(psql);
  return { execFile, spawn, default: { execFile, spawn } };
});

function counters(value: number) {
  return new Response(
    [
      `node_cpu_seconds_total{cpu="0",mode="idle"} ${value}`,
      `node_cpu_seconds_total{cpu="0",mode="user"} ${value}`,
      `node_disk_io_time_seconds_total{device="disk0"} ${value}`,
    ].join('\n')
  );
}

const testEnv: NodeJS.ProcessEnv = {
  SUPABASE_DB_URL: 'postgresql://postgres:test@localhost/postgres',
  LOAD_TEST_SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst',
  SUPABASE_SERVICE_ROLE_KEY: 'test-key',
};

function mockImmediateSamples() {
  psql.mockImplementation(async (_command, args: string[]) => ({
    stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
  }));
  const request = vi.fn(async () => counters(100));
  vi.stubGlobal('fetch', request);
  return request;
}

describe('platform sampler startup baseline failures', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('retries a failed baseline statement snapshot instead of losing the sampler', async () => {
    vi.useFakeTimers();
    const request = mockImmediateSamples();
    psql.mockRejectedValueOnce(
      Object.assign(new Error('boom'), { killed: true, signal: 'SIGKILL' })
    );
    const started = startLoadPlatformSampler(testEnv, 60, { loadStartAtMs: Date.now() + 60_000 });
    await vi.advanceTimersByTimeAsync(5_000);
    const sampler = await started;
    expect(
      psql.mock.calls.filter(([, args]) => args.at(-1)?.includes('pg_stat_statements')).length
    ).toBe(2);
    // One counter read: a baseline retry must not add a second Metrics API call.
    expect(request).toHaveBeenCalledTimes(1);
    await sampler.stop();
  });

  it('does not retry a baseline without a barrier, where load starts when it returns', async () => {
    vi.useFakeTimers();
    mockImmediateSamples();
    psql.mockRejectedValueOnce(new Error('boom'));
    const started = startLoadPlatformSampler(testEnv, 60);
    const failure = started.then(
      () => undefined,
      (error: Error) => error
    );
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await failure).toBeInstanceOf(Error);
    expect(
      psql.mock.calls.filter(([, args]) => args.at(-1)?.includes('pg_stat_statements')).length
    ).toBe(1);
  });

  it('does not retry a baseline that could no longer finish before the barrier', async () => {
    vi.useFakeTimers();
    mockImmediateSamples();
    psql.mockRejectedValue(Object.assign(new Error('x'), { code: 2, stderr: 'psql: timeout' }));
    // 20 s of budget: a 5 s pause plus another 15 s attempt cannot fit.
    const outcome = startLoadPlatformSampler(testEnv, 60, {
      loadStartAtMs: Date.now() + 19_000,
    }).then(
      () => new Error('sampler unexpectedly started'),
      (error: Error) => error
    );
    await vi.advanceTimersByTimeAsync(60_000);
    const error = await outcome;
    expect(error.message).toContain('Platform database telemetry query failed.');
    expect(
      psql.mock.calls.filter(([, args]) => args.at(-1)?.includes('pg_stat_statements')).length
    ).toBe(1);
  });

  it.each([
    ["password='my secret' sslmode=require", 'secret'],
    ['password="two words\\" quoted" host=db', 'quoted'],
  ])('redacts a whole quoted libpq password: %s', async (line, leaked) => {
    vi.useFakeTimers();
    mockImmediateSamples();
    psql.mockRejectedValue(Object.assign(new Error('x'), { code: 2, stderr: `psql: ${line}` }));
    const outcome = startLoadPlatformSampler(testEnv, 60).then(
      () => new Error('sampler unexpectedly started'),
      (error: Error) => error
    );
    await vi.advanceTimersByTimeAsync(60_000);
    const error = await outcome;
    expect(error.message).toContain('password=<redacted>');
    expect(error.message).not.toContain(leaked);
  });

  it('names the psql exit status and a redacted stderr line, never the raw error', async () => {
    vi.useFakeTimers();
    mockImmediateSamples();
    psql.mockRejectedValue(
      Object.assign(new Error('Command failed: psql postgresql://postgres:hunter2@db/postgres'), {
        code: 2,
        stderr:
          'psql: error: connection to server at "db" failed: password=hunter2 postgresql://postgres:hunter2@db/postgres\nsecond line',
      })
    );
    const outcome = startLoadPlatformSampler(testEnv, 60).then(
      () => new Error('sampler unexpectedly started'),
      (error: Error) => error
    );
    await vi.advanceTimersByTimeAsync(60_000);
    const error = await outcome;
    expect(error.message).toContain('Platform database telemetry query failed.');
    expect(error.message).toContain('psql exit status 2');
    expect(error.message).toContain('connection to server');
    expect(error.message).not.toContain('hunter2');
    expect(error.message).not.toContain('Command failed');
    expect(error.message).not.toContain('second line');
  });
});
