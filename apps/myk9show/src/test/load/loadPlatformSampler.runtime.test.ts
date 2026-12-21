import { afterEach, describe, expect, it, vi } from 'vitest';
import { startLoadPlatformSampler } from './loadPlatformSampler';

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

describe('runtime platform evidence', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('bounds database query and child-process lifetimes, not only connection setup', async () => {
    mockImmediateSamples();
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await sampler.stop();

    expect(psql).toHaveBeenCalledWith(
      'psql',
      expect.arrayContaining(['--quiet', '--command', 'SET statement_timeout = 10000']),
      expect.objectContaining({
        timeout: 15_000,
        killSignal: 'SIGKILL',
      })
    );
  });

  it('totals every statement and labels the top ones (MYK9-3200)', async () => {
    const snapshots = ['1|10|10|100\n2|5|5|50', '1|14|14|140\n2|5|5|50\n3|2|2|7'];
    psql.mockImplementation(async (_command, args: string[]) => {
      const sql = args.at(-1) ?? '';
      if (sql.includes('pg_class')) return { stdout: '1|SELECT dogs\n3|OTHER\n' };
      if (sql.includes('pg_stat_statements')) return { stdout: snapshots.shift() ?? '' };
      return { stdout: '10' };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => counters(100))
    );
    const result = await (await startLoadPlatformSampler(testEnv, 60)).stop();

    expect(result.statementTotals).toEqual({
      statements: 2,
      calls: 6,
      totalExecTimeMs: 47,
      incomparableStatements: 0,
    });
    expect(result.statementWindowMs).toBeGreaterThanOrEqual(0);
    expect(result.statementDeltas.map(delta => [delta.queryId, delta.label])).toEqual([
      ['1', 'SELECT dogs'],
      ['3', 'OTHER'],
    ]);
  });

  it('keeps the deltas, without labels, when the label read fails', async () => {
    const snapshots = ['1|10|10|100', '1|14|14|140'];
    psql.mockImplementation(async (_command, args: string[]) => {
      const sql = args.at(-1) ?? '';
      if (sql.includes('pg_class')) throw new Error('statement timeout');
      if (sql.includes('pg_stat_statements')) return { stdout: snapshots.shift() ?? '' };
      return { stdout: '10' };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => counters(100))
    );
    const result = await (await startLoadPlatformSampler(testEnv, 60)).stop();

    expect(result.statementDeltas).toHaveLength(1);
    expect(result.statementDeltas[0]).not.toHaveProperty('label');
    expect(result.statementTotals?.calls).toBe(4);
  });

  it('reads one grouped row per statement so roles and nesting are summed', async () => {
    mockImmediateSamples();
    await (await startLoadPlatformSampler(testEnv, 60)).stop();
    const sqls = psql.mock.calls.map(call => String((call[1] as string[]).at(-1)));
    expect(
      sqls.some(sql => /GROUP BY queryid/.test(sql) && /sum\(total_exec_time\)/.test(sql))
    ).toBe(true);
  });

  it('captures bounded scheduled and health-snapshot write deltas when enabled', async () => {
    const snapshots = [
      'cron:continuous-health-check|12\nhealth:cron-health-check:continuous|4',
      'cron:continuous-health-check|24\nhealth:cron-health-check:continuous|5',
    ];
    let scheduledSnapshot = 0;
    psql.mockImplementation(async (_command, args: string[]) => {
      const sql = args.at(-1) ?? '';
      if (sql.includes('pg_stat_statements')) return { stdout: '1|2|2|20' };
      if (sql.includes('cron.job_run_details')) {
        return { stdout: snapshots[scheduledSnapshot++] };
      }
      return { stdout: '10' };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => counters(100))
    );

    const sampler = await startLoadPlatformSampler(
      { ...testEnv, LOAD_TEST_CAPTURE_WRITE_ACTIVITY: 'true' },
      60
    );
    await expect(sampler.stop()).resolves.toMatchObject({
      scheduledWriteDeltas: [
        {
          source: 'cron:continuous-health-check',
          unit: 'job_runs',
          before: 12,
          after: 24,
          writes: 12,
        },
        {
          source: 'health:cron-health-check:continuous',
          unit: 'rows',
          before: 4,
          after: 5,
          writes: 1,
        },
      ],
    });
  });

  it('does not accumulate connection probes while an earlier one is pending', async () => {
    vi.useFakeTimers();
    mockImmediateSamples();
    let release: (value: { stdout: string }) => void = () => {};
    const slow = new Promise<{ stdout: string }>(resolve => {
      release = resolve;
    });
    let connectionCalls = 0;
    psql.mockImplementation((_command, args: string[]) => {
      if (args.at(-1)?.includes('pg_stat_statements')) {
        return Promise.resolve({ stdout: '1|2|2|20' });
      }
      if (args.at(-1)?.includes('pg_stat_database'))
        return Promise.resolve({ stdout: '0|0|0|0|0' });
      connectionCalls += 1;
      return connectionCalls === 1 ? slow : Promise.resolve({ stdout: '10' });
    });
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(6_000);
    const callsWhilePending = connectionCalls;
    release({ stdout: '10' });
    const result = await sampler.stop();

    expect(callsWhilePending).toBe(1);
    // Skipped scheduled observations must not look like complete peak evidence.
    expect(Number.isNaN(result.peakConnections)).toBe(true);
    // ...and each one is recorded by why it was missed (MYK9-3258).
    expect(result.connectionSampling?.failures).toEqual([{ kind: 'busy', count: 3 }]);
    expect(result.connectionSampling?.longestGapMs).toBeGreaterThanOrEqual(6_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('shares concurrent shutdown and takes final observations exactly once', async () => {
    vi.useFakeTimers();
    const request = mockImmediateSamples();
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    const [first, second] = await Promise.all([sampler.stop(), sampler.stop()]);

    expect(first).toBe(second);
    expect(await sampler.stop()).toBe(first);
    expect(request).toHaveBeenCalledTimes(2);
    expect(
      psql.mock.calls.filter(([, args]) => args.at(-1).includes('pg_stat_statements'))
    ).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['', '   ', '-1', '1.5', 'NaN', '1\n2'])(
    'rejects invalid connection evidence %j instead of reporting a peak',
    async output => {
      mockImmediateSamples();
      psql.mockImplementation(async (_command, args: string[]) => ({
        stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : output,
      }));
      const sampler = await startLoadPlatformSampler(testEnv, 60);

      expect(Number.isNaN((await sampler.stop()).peakConnections)).toBe(true);
    }
  );

  it.each(['database', 'resource'])(
    'does not start periodic work or expose raw errors when %s startup fails',
    async source => {
      vi.useFakeTimers();
      const request = mockImmediateSamples();
      // The baseline statement snapshot is retried (three attempts), so a startup
      // failure has to fail every attempt to abort the sampler.
      if (source === 'database') psql.mockRejectedValue(new Error('secret-body'));
      // The initial resource sample is retried like every other one, so a
      // startup failure has to fail both attempts to abort the sampler.
      else request.mockRejectedValue(new Error('secret-body'));

      const started = expect(startLoadPlatformSampler(testEnv, 60)).rejects.toThrow(
        source === 'database'
          ? 'Platform database telemetry query failed.'
          : 'Platform resource sample failed: transport'
      );
      await vi.advanceTimersByTimeAsync(60_000);
      await started;
      expect(psql).toHaveBeenCalledTimes(1);
      // Resource startup: one attempt plus its retry. Database startup fails
      // before the resource read is awaited, so only the initial call happens.
      expect(request).toHaveBeenCalledTimes(source === 'resource' ? 2 : 1);
      // The point of the test: no periodic work was scheduled either way.
      expect(vi.getTimerCount()).toBe(0);
    }
  );

  it.each(['initial connection', 'final connection', 'final statement'])(
    'preserves missing evidence after a failed %s query',
    async phase => {
      vi.useFakeTimers();
      mockImmediateSamples();
      let connections = 0;
      let snapshots = 0;
      psql.mockImplementation(async (_command, args: string[]) => {
        if (args.at(-1)?.includes('pg_stat_database')) return { stdout: '0|0|0|0|0' };
        const statement = args.at(-1)?.includes('pg_stat_statements');
        if (statement) snapshots += 1;
        else connections += 1;
        if (
          (phase === 'initial connection' && !statement && connections === 1) ||
          (phase === 'final connection' && !statement && connections === 2) ||
          (phase === 'final statement' && statement && snapshots === 2)
        ) {
          throw new Error('secret-body');
        }
        return { stdout: statement ? `1|${snapshots}|2|20` : '10' };
      });
      const sampler = await startLoadPlatformSampler(testEnv, 60);
      const result = await sampler.stop();

      if (phase === 'final statement') expect(result.statementDeltas).toEqual([]);
      else expect(Number.isNaN(result.peakConnections)).toBe(true);
      expect(JSON.stringify(result)).not.toContain('secret-body');
      expect(vi.getTimerCount()).toBe(0);
    }
  );

  it('drains an in-flight command timeout once without scheduling more probes', async () => {
    vi.useFakeTimers();
    mockImmediateSamples();
    let connections = 0;
    psql.mockImplementation((_command, args: string[]) => {
      if (args.at(-1)?.includes('pg_stat_statements')) {
        return Promise.resolve({ stdout: '1|2|2|20' });
      }
      if (args.at(-1)?.includes('pg_stat_database'))
        return Promise.resolve({ stdout: '0|0|0|0|0' });
      connections += 1;
      return connections === 1
        ? new Promise((_, reject) => setTimeout(() => reject(new Error('secret-body')), 15_000))
        : Promise.resolve({ stdout: '10' });
    });
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    const stopping = sampler.stop();
    expect(sampler.stop()).toBe(stopping);
    await vi.advanceTimersByTimeAsync(15_000);
    const result = await stopping;

    expect(Number.isNaN(result.peakConnections)).toBe(true);
    expect(connections).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps existing database options and credentials out of command arguments', async () => {
    mockImmediateSamples();
    const sampler = await startLoadPlatformSampler(
      { ...testEnv, PGOPTIONS: '-c application_name=g9-telemetry' },
      60
    );
    await sampler.stop();

    const sessionCalls = psql.mock.calls.filter(([, , options]) => options?.session === true);
    // The held probe session (MYK9-3258) gets the same credential handling; its
    // deadline is the session's own and is pinned in loadPlatformPsqlSession.test.ts.
    expect(sessionCalls.length).toBeGreaterThan(0);
    for (const [, args, options] of sessionCalls) {
      expect(args.join(' ')).not.toContain('postgresql://');
      expect(args.join(' ')).not.toContain('test');
      expect(args).toContain('--quiet');
      expect(options).toMatchObject({
        env: { PGPASSWORD: 'test', PGOPTIONS: '-c application_name=g9-telemetry' },
      });
    }
    for (const [, args, options] of psql.mock.calls.filter(
      ([, , options]) => options?.session !== true
    )) {
      expect(args.join(' ')).not.toContain('postgresql://');
      expect(args.join(' ')).not.toContain('test');
      expect(options).toMatchObject({
        timeout: 15_000,
        killSignal: 'SIGKILL',
        env: {
          PGPASSWORD: 'test',
          PGOPTIONS: '-c application_name=g9-telemetry',
        },
      });
      expect(args.slice(-5)).toEqual([
        '--quiet',
        '--command',
        'SET statement_timeout = 10000',
        '--command',
        expect.stringContaining('SELECT'),
      ]);
    }
  });

  it('retries transient Metrics API HTTP failures before recording a lost sample', async () => {
    vi.useFakeTimers();
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(counters(100))
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(counters(110))
        .mockResolvedValueOnce(counters(120))
    );
    const sampler = await startLoadPlatformSampler(
      {
        SUPABASE_DB_URL: 'postgresql://postgres:test@localhost/postgres',
        LOAD_TEST_SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
      },
      60
    );
    await vi.advanceTimersByTimeAsync(60_000);
    const result = await sampler.stop();

    expect(result).toMatchObject({
      resourceSampling: {
        attempts: 3,
        succeeded: 3,
        failures: [],
        retried: 1,
      },
    });
    expect(result.peakCpuPercent).toBeGreaterThan(0);
    expect(result.peakIoPercent).toBeGreaterThan(0);
  });

  it.each(['timeout', 'transport', 'invalid-counters'] as const)(
    'classifies %s without leaking raw errors or response bodies',
    async kind => {
      vi.useFakeTimers();
      psql.mockImplementation(async (_command, args: string[]) => ({
        stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
      }));
      const request = vi.fn().mockResolvedValueOnce(counters(100));
      if (kind === 'invalid-counters') {
        // Not transient, so it is never retried: one rejection is the failure.
        request.mockResolvedValueOnce(new Response('secret-body'));
      } else {
        // Transient kinds get one retry, so a recorded failure needs BOTH
        // attempts to fail — otherwise the retry would silently rescue it.
        const transient = () =>
          Object.assign(new Error('secret-body'), {
            name: kind === 'timeout' ? 'TimeoutError' : 'TypeError',
          });
        request.mockRejectedValueOnce(transient()).mockRejectedValueOnce(transient());
      }
      vi.stubGlobal('fetch', request);
      const sampler = await startLoadPlatformSampler(
        {
          SUPABASE_DB_URL: 'postgresql://postgres:test@localhost/postgres',
          LOAD_TEST_SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst',
          SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        },
        60
      );
      const result = await sampler.stop();
      expect(result.resourceSampling).toEqual({
        attempts: 2,
        succeeded: 1,
        // Doubles as a classification pin: transient kinds are retried once,
        // and a malformed response — which would fail identically on a second
        // attempt — is not.
        retried: kind === 'invalid-counters' ? 0 : 1,
        failures: [{ kind, count: 1 }],
      });
      expect(JSON.stringify(result)).not.toContain('secret-body');
    }
  );

  it('records every resource sample as a CPU/IO series with a summary (MYK9-126)', async () => {
    mockImmediateSamples();
    let value = 100;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        value += 30;
        return counters(value);
      })
    );
    vi.useFakeTimers();
    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(120_000);
    const result = await sampler.stop();

    // Two interval samples, then the closing one stop() takes. The closing
    // sample covers a zero-length window here, so its utilization is NaN and the
    // summary leaves it out rather than counting it as 0%.
    expect(result.resourceSeries).toHaveLength(3);
    for (const sample of result.resourceSeries?.slice(0, 2) ?? []) {
      expect(sample.intervalSeconds).toBe(60);
      expect(sample.cpuPercent).toBeGreaterThan(0);
    }
    expect(result.resourceSummary?.samples).toBe(2);
    expect(result.resourceSummary?.cpuPeakPercent).toBe(result.peakCpuPercent);
  });

  it('retries a transient sample so one blip does not cost the peak', async () => {
    // Run 33038456110 lost 3 of 14 samples to Metrics API timeouts, and with
    // them the entire CPU/IO/connection picture. A dropped sample also widens
    // the next sampling window, averaging away the spike a peak exists to catch.
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    vi.useFakeTimers();
    let call = 0;
    // A fresh Response per call: a body can only be read once.
    const request = vi.fn(async () => {
      call += 1;
      if (call === 2) throw Object.assign(new Error('blip'), { name: 'TimeoutError' });
      return counters(100 + call * 20);
    });
    vi.stubGlobal('fetch', request);

    const sampler = await startLoadPlatformSampler(testEnv, 60);
    // Real elapsed time, or resourceUtilization returns NaN for a zero-length
    // window whether or not sampling succeeded.
    await vi.advanceTimersByTimeAsync(60_000);
    const result = await sampler.stop();

    // The blip was retried away rather than recorded. Note the window it covers
    // is wider than nominal -- the retry costs time -- so this asserts no
    // recorded failure, not an unaffected sampling window.
    const sampling = result.resourceSampling;
    expect(sampling).toBeDefined();
    expect(sampling?.failures).toEqual([]);
    expect(sampling?.succeeded).toBe(sampling?.attempts);
    // And the peak survives as a real number instead of fail-closed NaN.
    expect(Number.isNaN(result.peakCpuPercent)).toBe(false);
  });

  it('retains resource peaks after ONE lost sample at high coverage', async () => {
    // A partial resource sample remains valid lower-bound evidence. The failure
    // is retained in resourceSampling for diagnosis, while the evaluator fails
    // closed only when no valid resource sample exists.
    vi.useFakeTimers();
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    let call = 0;
    const request = vi.fn(async () => {
      call += 1;
      // Fail one sample on both attempts so the retry cannot rescue it, then
      // succeed for the rest of a long run.
      if (call === 2 || call === 3) {
        throw Object.assign(new Error('down'), { name: 'TimeoutError' });
      }
      return counters(100 + call * 10);
    });
    vi.stubGlobal('fetch', request);

    const sampler = await startLoadPlatformSampler(testEnv, 60);
    for (let minute = 0; minute < 9; minute += 1) {
      await vi.advanceTimersByTimeAsync(60_000);
    }
    const result = await sampler.stop();

    const sampling = result.resourceSampling;
    // Coverage is comfortably above any 80% bar...
    expect((sampling?.succeeded ?? 0) / (sampling?.attempts ?? 1)).toBeGreaterThan(0.8);
    // ...and the peak remains available as a lower-bound measurement.
    expect(result.peakCpuPercent).toBeGreaterThan(0);
  });

  it('fails closed on ONE lost connection probe even at high coverage', async () => {
    vi.useFakeTimers();
    let connectionCalls = 0;
    psql.mockImplementation(async (_command, args: string[]) => {
      if (args.at(-1)?.includes('pg_stat_statements')) return { stdout: '1|2|2|20' };
      if (args.at(-1)?.includes('pg_stat_database')) return { stdout: '0|0|0|0|0' };
      connectionCalls += 1;
      if (connectionCalls === 3) throw new Error('pool busy');
      return { stdout: '10' };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => counters(100))
    );

    const sampler = await startLoadPlatformSampler(testEnv, 60);
    await vi.advanceTimersByTimeAsync(40_000);
    const result = await sampler.stop();

    const sampling = result.connectionSampling;
    expect((sampling?.succeeded ?? 0) / (sampling?.attempts ?? 1)).toBeGreaterThan(0.8);
    expect(Number.isNaN(result.peakConnections)).toBe(true);
  });

  it('withholds the peak when sampling is broadly failing', async () => {
    psql.mockImplementation(async (_command, args: string[]) => ({
      stdout: args.at(-1)?.includes('pg_stat_statements') ? '1|2|2|20' : '10',
    }));
    const dead = () => Object.assign(new Error('down'), { name: 'TimeoutError' });
    const request = vi.fn().mockResolvedValueOnce(counters(100)).mockRejectedValue(dead());
    vi.stubGlobal('fetch', request);

    const sampler = await startLoadPlatformSampler(testEnv, 60);
    const result = await sampler.stop();

    // Broad failure, not a single blip.
    expect(result.resourceSampling?.succeeded).toBe(1);
    expect(Number.isNaN(result.peakCpuPercent)).toBe(true);
    // Coverage is a first-class field, not something to divide out of attempts.
    expect(result.resourceCoveragePercent).toBe(50);
    expect(result.connectionCoveragePercent).toBe(100);
  });
});
