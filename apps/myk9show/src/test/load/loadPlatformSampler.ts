import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { PlatformObservation, StatementDelta } from './loadEvaluation';
import {
  CONNECTION_ACTIVITY_SQL,
  DATABASE_COUNTERS_SQL,
  databaseCounterDeltas,
  parseConnectionActivity,
  parseDatabaseCounters,
  type DatabaseCounters,
} from './loadPlatformDatabase';
import { connectionSeries } from './loadPlatformConnections';
import { summarizeObservedPeaks } from './loadPlatformPeaks';
import { memoryReading, summarizePressureSeries } from './loadPlatformPressure';
import { summarizeResourceSeries } from './loadPlatformResources';
import { createResourceStream, readResourceCountersWithRetry } from './loadPlatformResourceStream';
import { platformCoverage } from './loadVerdict';
import {
  attachStatementLabels,
  parseStatementLabels,
  statementLabelSql,
  statementTotals,
  TOP_STATEMENTS_IN_EVIDENCE,
} from './loadStatementCost';
import { openPsqlSession, PsqlSessionError } from './loadPlatformPsqlSession';
import { connectionMissTracker } from './loadPlatformSamplingPlan';
import {
  parseScheduledWriteSnapshot,
  scheduledWriteDeltas,
  type ScheduledWriteSnapshot,
} from './loadScheduledWriteEvidence';

export {
  parsePrometheusResourceCounters,
  resourceUtilization,
  type ResourceCounters,
} from './loadPlatformResourceStream';

const execFileAsync = promisify(execFile);
// One row per statement: pg_stat_statements keys on (user, database, statement, top-level), so an
// ungrouped read keeps only the last role's or nested call's row and understates the cost.
const STATEMENT_SNAPSHOT_SQL = `
SELECT queryid::text, sum(calls), sum(rows), sum(total_exec_time)
FROM pg_stat_statements
WHERE queryid IS NOT NULL
GROUP BY queryid;
`;
function scheduledWriteSnapshotSql(windowStart: string): string {
  const escapedWindowStart = windowStart.replaceAll("'", "''");
  return `
SELECT 'cron:' || COALESCE(j.jobname, '<unknown>'), count(*)
FROM cron.job_run_details AS d
LEFT JOIN cron.job AS j ON j.jobid = d.jobid
WHERE d.start_time >= '${escapedWindowStart}'::timestamptz
GROUP BY 1
UNION ALL
SELECT 'health:' || COALESCE(source, '<unknown>') || ':' || COALESCE(run_mode, '<default>'), count(*)
FROM public.system_health_snapshots
WHERE created_at >= '${escapedWindowStart}'::timestamptz
GROUP BY 1;
`;
}

interface StatementSnapshot {
  calls: number;
  rows: number;
  totalExecTimeMs: number;
}

interface DatabaseCommand {
  args: string[];
  env: NodeJS.ProcessEnv;
}

export interface LoadPlatformSampler {
  stop(): Promise<PlatformObservation>;
}

export interface LoadPlatformSamplerOptions {
  /**
   * The synchronized load barrier. The baseline is acquired before it, but
   * nothing earlier than it may count toward coverage or peaks: pre-start samples
   * hit an idle project and would inflate both the coverage verdict and the
   * "healthy" side of the peaks. Omit when the caller starts load immediately.
   */
  loadStartAtMs?: number;
}

export async function startLoadPlatformSampler(
  env: NodeJS.ProcessEnv,
  connectionCap: number,
  options: LoadPlatformSamplerOptions = {}
): Promise<LoadPlatformSampler> {
  const databaseUrl = env.SUPABASE_DB_URL;
  if (!databaseUrl) throw new Error('Missing SUPABASE_DB_URL for platform telemetry.');

  const command = databaseCommand(databaseUrl, env);
  const captureScheduledWrites = env.LOAD_TEST_CAPTURE_WRITE_ACTIVITY === 'true';
  // With a barrier the scheduled-write window opens AT it, not at the (earlier)
  // baseline, so a cron run in the idle lead is not attributed to the load.
  const scheduledWindowStart = new Date(options.loadStartAtMs ?? Date.now()).toISOString();
  let initialResourcesAt = Date.now();
  // When each statement snapshot was actually read: the totals cover this span, not the workload's.
  let baselineAtMs = Date.now();
  const [baseline, initialResources, initialScheduledWrites] = await Promise.all([
    readStatementBaselineWithRetry(command, options.loadStartAtMs).then(snapshot => {
      baselineAtMs = Date.now();
      return snapshot;
    }),
    // Retried like every other sample. Unprotected, a startup timeout rejects
    // the whole sampler and produces no artifact at all — losing everything in
    // precisely the transient case the retry exists to survive.
    readResourceCountersWithRetry(env).then(counters => {
      // Stamped when the counters were read, not when a slower baseline finishes,
      // so the first utilization interval is not shortened by a baseline retry.
      initialResourcesAt = Date.now();
      return counters;
    }),
    captureScheduledWrites
      ? readScheduledWriteSnapshot(command, scheduledWindowStart)
          .then(snapshot => ({ snapshot, succeeded: true }))
          .catch(() => ({ snapshot: new Map(), succeeded: false }))
      : Promise.resolve(undefined),
  ]);
  const initialDatabaseCounters = await readDatabaseCounters(command);
  const preLoadMemory = memoryReading(initialResources.pressure, initialResourcesAt);
  const resources = createResourceStream(env, initialResources, initialResourcesAt);
  let peakConnections = 0;
  let peakActiveStatements: number | undefined;
  let peakWaitingStatements: number | undefined;
  let connectionAttempts = 0;
  let connectionSuccesses = 0;
  let stopPromise: Promise<PlatformObservation> | undefined;
  let connectionSample: Promise<void> | undefined;
  const pendingSamples = new Set<Promise<void>>();

  // One held connection for the 2 s probe, not a new psql per probe (MYK9-3258).
  const connectionProbe = openPsqlSession(command, {
    timeoutMs: PSQL_ATTEMPT_TIMEOUT_MS,
    statementTimeoutMs: 10_000,
  });
  const connectionMisses = connectionMissTracker();
  const sources = connectionSeries();
  const sampleConnections = () => {
    connectionAttempts += 1;
    if (connectionSample) {
      // A skipped scheduled observation is missing peak evidence, not a success.
      connectionMisses.miss('busy', Date.now());
      return;
    }
    const task = connectionProbe
      .query(CONNECTION_ACTIVITY_SQL)
      .then(parseConnectionActivity)
      .then(activity => {
        connectionSuccesses += 1;
        connectionMisses.success(Date.now());
        peakConnections = Math.max(peakConnections, activity.connections);
        sources.observe(Date.now(), activity.connections, activity.bySource);
        if (activity.active !== undefined) {
          peakActiveStatements = Math.max(peakActiveStatements ?? 0, activity.active);
          peakWaitingStatements = Math.max(peakWaitingStatements ?? 0, activity.waiting ?? 0);
        }
      })
      .catch((error: unknown) =>
        connectionMisses.miss(error instanceof PsqlSessionError ? error.kind : 'error', Date.now())
      )
      .finally(() => {
        connectionSample = undefined;
        pendingSamples.delete(task);
      });
    connectionSample = task;
    pendingSamples.add(task);
  };

  let connectionInterval: NodeJS.Timeout | undefined;
  let begun = false;
  const baselineAtBarrier = options.loadStartAtMs !== undefined;
  const beginSampling = () => {
    begun = true;
    connectionMisses.start(Date.now());
    sampleConnections();
    connectionInterval = setInterval(sampleConnections, 2_000);
    resources.start(options.loadStartAtMs);
  };
  // Until the barrier nothing is counted, so no pre-start attempt or peak exists
  // to leak into the verdict.
  const barrierWaitMs = Math.max(0, (options.loadStartAtMs ?? 0) - Date.now());
  let barrierTimer: NodeJS.Timeout | undefined;
  if (barrierWaitMs > 0) barrierTimer = setTimeout(beginSampling, barrierWaitMs);
  else beginSampling();

  return {
    stop() {
      if (stopPromise) return stopPromise;
      clearTimeout(barrierTimer);
      clearInterval(connectionInterval);
      // Ends the measured window now: nothing read while stopping extends it.
      const resourcesStopped = resources.stop(begun || !baselineAtBarrier);
      stopPromise = (async () => {
        await Promise.all(pendingSamples);
        // Stopped before the barrier: only idle-project data exists, and it must
        // not read as complete coverage.
        if (begun || !baselineAtBarrier) {
          sampleConnections();
        }
        await Promise.all(pendingSamples);
        connectionProbe.close();
        const resource = await resourcesStopped;

        let finalSnapshotAtMs = Date.now();
        const [finalSnapshot, finalScheduledWrites, finalDatabaseCounters] = await Promise.all([
          readStatementSnapshot(command)
            .then(snapshot => {
              finalSnapshotAtMs = Date.now();
              return snapshot;
            })
            .catch(() => undefined),
          captureScheduledWrites
            ? readScheduledWriteSnapshot(command, scheduledWindowStart)
                .then(snapshot => ({ snapshot, succeeded: true }))
                .catch(() => ({ snapshot: new Map(), succeeded: false }))
            : Promise.resolve(undefined),
          readDatabaseCounters(command),
        ]);
        // Connections remain zero-tolerance. Probes run every 2s, so a single ~15s
        // psql stall costs ~7 consecutive skips out of ~450 attempts -- under 2%,
        // which no percentage bar catches -- and psql stalls precisely when the
        // pool is at its cap. The misses cluster on the breach they would hide,
        // and the gate only fails when connections EXCEED the cap, so tolerating
        // them is a silent pass on the capacity verdict itself.
        //
        // This stays closed.
        const connectionSampling = {
          attempts: connectionAttempts,
          succeeded: connectionSuccesses,
          ...connectionMisses.summary(),
        };
        return {
          ...summarizeObservedPeaks({
            peakCpuPercent: resource.peakCpuPercent,
            peakIoPercent: resource.peakIoPercent,
            peakConnections,
            connectionAttempts,
            connectionSuccesses,
          }),
          connectionCap,
          statementDeltas: finalSnapshot
            ? await withStatementLabels(command, statementDeltas(baseline, finalSnapshot))
            : [],
          ...(finalSnapshot
            ? {
                statementTotals: statementTotals(baseline, finalSnapshot),
                statementWindowMs: Math.max(0, finalSnapshotAtMs - baselineAtMs),
              }
            : {}),
          scheduledWriteDeltas:
            initialScheduledWrites?.succeeded && finalScheduledWrites?.succeeded
              ? scheduledWriteDeltas(initialScheduledWrites.snapshot, finalScheduledWrites.snapshot)
              : undefined,
          scheduledWriteCapture: {
            enabled: captureScheduledWrites,
            baselineSucceeded: initialScheduledWrites?.succeeded ?? false,
            finalSucceeded: finalScheduledWrites?.succeeded ?? false,
          },
          resourceSampling: resource.sampling,
          connectionSampling,
          databaseActivity: {
            ...(peakActiveStatements !== undefined ? { peakActive: peakActiveStatements } : {}),
            ...(peakWaitingStatements !== undefined ? { peakWaiting: peakWaitingStatements } : {}),
            deltas: databaseCounterDeltas(initialDatabaseCounters, finalDatabaseCounters),
            connectionSeries: sources.samples(),
            apiPoolMax: initialResources.apiPoolMax,
          },
          resourceSeries: resource.resourceSeries,
          pressureSeries: resource.pressureSeries,
          pressureSummary: summarizePressureSeries(resource.pressureSeries),
          resourceSummary: summarizeResourceSeries(resource.resourceSeries),
          ...(preLoadMemory ? { preLoadMemory } : {}),
          // First-class so the summary and the no-verdict rule read one number.
          ...platformCoverage({ resourceSampling: resource.sampling, connectionSampling }),
        };
      })();
      return stopPromise;
    },
  };
}

async function readScheduledWriteSnapshot(
  command: DatabaseCommand,
  windowStart: string
): Promise<ScheduledWriteSnapshot> {
  return parseScheduledWriteSnapshot(
    await runPsql(command, scheduledWriteSnapshotSql(windowStart))
  );
}

/**
 * Statement labels (command and public table or function names, never text) for the rows
 * the evidence prints, read once after the run. Best effort: a failed read leaves the ids,
 * which still identify the statements, and never costs the run its telemetry.
 */
async function withStatementLabels(
  command: DatabaseCommand,
  deltas: StatementDelta[]
): Promise<StatementDelta[]> {
  const top = [...deltas]
    .sort((left, right) => right.totalExecTimeMs - left.totalExecTimeMs)
    .slice(0, TOP_STATEMENTS_IN_EVIDENCE)
    .map(delta => delta.queryId);
  if (top.length === 0) return deltas;
  try {
    return attachStatementLabels(
      deltas,
      parseStatementLabels(await runPsql(command, statementLabelSql(top)))
    );
  } catch {
    return deltas;
  }
}

export function statementDeltas(
  baseline: ReadonlyMap<string, StatementSnapshot>,
  finalSnapshot: ReadonlyMap<string, StatementSnapshot>
): StatementDelta[] {
  const deltas: StatementDelta[] = [];
  for (const [queryId, finalValue] of finalSnapshot) {
    const initial = baseline.get(queryId);
    const calls = Math.max(0, finalValue.calls - (initial?.calls ?? 0));
    if (calls === 0) continue;
    const rows = Math.max(0, finalValue.rows - (initial?.rows ?? 0));
    const totalExecTimeMs = Math.max(
      0,
      finalValue.totalExecTimeMs - (initial?.totalExecTimeMs ?? 0)
    );
    deltas.push({
      queryId,
      calls,
      rows,
      totalExecTimeMs,
      meanExecTimeMs: totalExecTimeMs / calls,
    });
  }
  return deltas.sort((left, right) => right.totalExecTimeMs - left.totalExecTimeMs).slice(0, 20);
}

function databaseCommand(databaseUrl: string, baseEnv: NodeJS.ProcessEnv): DatabaseCommand {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('SUPABASE_DB_URL is not a valid database URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new Error('SUPABASE_DB_URL must be a PostgreSQL URL.');
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database || !parsed.username) throw new Error('SUPABASE_DB_URL is incomplete.');
  const password = parsed.password
    ? decodeURIComponent(parsed.password)
    : baseEnv.SUPABASE_DB_PASSWORD;
  if (!password) throw new Error('Missing Supabase database password.');

  return {
    args: [
      '--no-password',
      '--host',
      parsed.hostname,
      '--port',
      parsed.port || '5432',
      '--username',
      decodeURIComponent(parsed.username),
      '--dbname',
      database,
      '-X',
      '-v',
      'ON_ERROR_STOP=1',
      '-At',
      '-F',
      '|',
    ],
    env: {
      ...baseEnv,
      PGPASSWORD: password,
      PGCONNECT_TIMEOUT: '10',
      PGSSLMODE:
        parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' ? 'disable' : 'require',
    },
  };
}

async function runPsql(command: DatabaseCommand, sql: string): Promise<string> {
  try {
    // Session-mode Supavisor need not forward PGOPTIONS. Set the deadline via SQL
    // on this telemetry connection; ON_ERROR_STOP prevents sampling if SET fails.
    const result = await execFileAsync(
      'psql',
      [...command.args, '--quiet', '--command', 'SET statement_timeout = 10000', '--command', sql],
      {
        env: command.env,
        encoding: 'utf8',
        maxBuffer: 4 * 1024 * 1024,
        timeout: PSQL_ATTEMPT_TIMEOUT_MS,
        killSignal: 'SIGKILL',
      }
    );
    return result.stdout;
  } catch (error) {
    throw new Error(`Platform database telemetry query failed. ${describePsqlFailure(error)}`);
  }
}

const PSQL_STDERR_EXCERPT_CHARS = 200;

/**
 * Run 49121022030 lost its whole platform record to a bare "query failed": the
 * cause (statement timeout, the 15 s kill, a refused connection) was thrown away.
 * Reports the exit status or kill signal and the first stderr line, with
 * connection strings and passwords removed and the length bounded. Never the
 * error's own message, which can echo the command line.
 */
function describePsqlFailure(error: unknown): string {
  const failure = (typeof error === 'object' && error !== null ? error : {}) as {
    code?: unknown;
    signal?: unknown;
    killed?: unknown;
    stderr?: unknown;
  };
  const status =
    typeof failure.signal === 'string' && failure.signal
      ? `killed by ${failure.signal}`
      : typeof failure.code === 'number'
        ? `exit status ${failure.code}`
        : failure.killed === true
          ? 'killed'
          : 'no exit status';
  const stderrLine =
    typeof failure.stderr === 'string'
      ? (failure.stderr.split(/\r?\n/).find(line => line.trim()) ?? '')
      : '';
  const excerpt = stderrLine
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')
    .replace(/password\s*=\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\S+)/gi, 'password=<redacted>')
    .trim()
    .slice(0, PSQL_STDERR_EXCERPT_CHARS);
  return excerpt ? `psql ${status}: ${excerpt}` : `psql ${status}.`;
}

const BASELINE_ATTEMPTS = 3;
const BASELINE_BACKOFF_MS = 5_000;
const PSQL_ATTEMPT_TIMEOUT_MS = 15_000;

/**
 * The startup baseline is read ~15 s before the barrier, exactly when 16 shards
 * are hydrating, and one slow answer used to end the whole sampler with no
 * artifact. A late baseline is better than none: retry with a growing pause.
 */
async function readStatementBaselineWithRetry(
  command: DatabaseCommand,
  barrierAtMs: number | undefined
): Promise<Map<string, StatementSnapshot>> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await readStatementSnapshot(command);
    } catch (error) {
      // Only a barrier run retries: its baseline is pre-load evidence with a fixed
      // budget (assertBaselineBeforeStart discards a baseline landing after the
      // start). Without a barrier, load starts when the baseline returns, so a
      // retry would only add idle time to the first utilization interval.
      if (barrierAtMs === undefined || attempt >= BASELINE_ATTEMPTS) throw error;
      const pauseMs = attempt * BASELINE_BACKOFF_MS;
      // Only start a retry when a whole further attempt can still finish before the barrier.
      if (Date.now() + pauseMs + PSQL_ATTEMPT_TIMEOUT_MS > barrierAtMs) throw error;
      const message = error instanceof Error ? error.message : 'unknown failure';
      console.warn(
        `[platform-sampler] baseline statement snapshot attempt ${attempt} failed (${message}); retrying in ${pauseMs} ms`
      );
      await new Promise(resolve => setTimeout(resolve, pauseMs));
    }
  }
}

async function readStatementSnapshot(
  command: DatabaseCommand
): Promise<Map<string, StatementSnapshot>> {
  const output = await runPsql(command, STATEMENT_SNAPSHOT_SQL);
  const snapshot = new Map<string, StatementSnapshot>();
  for (const line of output.trim().split(/\r?\n/)) {
    if (!line) continue;
    const [queryId, calls, rows, totalExecTimeMs] = line.split('|');
    const parsed = {
      calls: Number(calls),
      rows: Number(rows),
      totalExecTimeMs: Number(totalExecTimeMs),
    };
    if (
      !queryId ||
      !Number.isFinite(parsed.calls) ||
      !Number.isFinite(parsed.rows) ||
      !Number.isFinite(parsed.totalExecTimeMs)
    ) {
      throw new Error('Platform statement telemetry returned an invalid row.');
    }
    snapshot.set(queryId, parsed);
  }
  return snapshot;
}

/** Best effort: a failed read leaves the counters out of the report and never costs the run. */
async function readDatabaseCounters(
  command: DatabaseCommand
): Promise<DatabaseCounters | undefined> {
  try {
    return parseDatabaseCounters(await runPsql(command, DATABASE_COUNTERS_SQL));
  } catch {
    return undefined;
  }
}
