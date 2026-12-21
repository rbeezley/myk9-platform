import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  PlatformObservation,
  ResourceSamplingFailure,
  StatementDelta,
} from './loadEvaluation';
import {
  CONNECTION_ACTIVITY_SQL,
  DATABASE_COUNTERS_SQL,
  databaseCounterDeltas,
  parseConnectionActivity,
  parseDatabaseCounters,
  type DatabaseCounters,
} from './loadPlatformDatabase';
import { summarizeObservedPeaks } from './loadPlatformPeaks';
import {
  cpuCountersUnchanged,
  parsePressureCounters,
  pressureInterval,
  summarizePressureSeries,
  type PlatformPressureSample,
  type PressureCounters,
} from './loadPlatformPressure';
import { summarizeResourceSeries, type PlatformResourceSample } from './loadPlatformResources';
import { platformCoverage } from './loadVerdict';
import {
  attachStatementLabels,
  parseStatementLabels,
  statementLabelSql,
  statementTotals,
  TOP_STATEMENTS_IN_EVIDENCE,
} from './loadStatementCost';
import { METRICS_ATTEMPT_TIMEOUT_MS } from './loadPlatformWindow';
import { openPsqlSession, PsqlSessionError } from './loadPlatformPsqlSession';
import {
  connectionMissTracker,
  RESOURCE_INTERVAL_MS,
  resourceRereadFits,
  STALE_REREAD_DELAY_MS,
} from './loadPlatformSamplingPlan';
import {
  parseScheduledWriteSnapshot,
  scheduledWriteDeltas,
  type ScheduledWriteSnapshot,
} from './loadScheduledWriteEvidence';

class ResourceSampleError extends Error {
  constructor(
    readonly kind: ResourceSamplingFailure['kind'],
    readonly status?: number
  ) {
    super(`Platform resource sample failed: ${kind}`);
  }
}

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

export interface ResourceCounters {
  cpuSecondsByMode: ReadonlyMap<string, number>;
  diskIoSecondsByDevice: ReadonlyMap<string, number>;
  /** Memory, swap and disk counters from the same response (MYK9-3223). */
  pressure?: PressureCounters;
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
  let peakConnections = 0;
  let peakActiveStatements: number | undefined;
  let peakWaitingStatements: number | undefined;
  let connectionAttempts = 0;
  let connectionSuccesses = 0;
  const resourceFailures: ResourceSamplingFailure[] = [];
  const resourceSeries: PlatformResourceSample[] = [];
  const pressureSeries: PlatformPressureSample[] = [];
  // The baseline read counts as the first resource sample only when load starts
  // with the sampler. Ahead of a barrier it is pre-load evidence, not coverage.
  const baselineAtBarrier = options.loadStartAtMs !== undefined;
  let resourceAttempts = baselineAtBarrier ? 0 : 1;
  let resourceSuccesses = baselineAtBarrier ? 0 : 1;
  // A rescued blip would otherwise leave no trace, hiding that the Metrics API
  // is degrading and that the retry widened that sample's window past nominal.
  let resourceRetries = 0;
  // Stale answers read again later in their slot (MYK9-3258), kept apart from
  // transport retries so the artifact still shows how often counters were stale.
  let staleRereads = 0;
  let peakCpuPercent = Number.NaN;
  let peakIoPercent = Number.NaN;
  let previousResources = initialResources;
  let previousResourceSampleAt = initialResourcesAt;
  let stopPromise: Promise<PlatformObservation> | undefined;
  let connectionSample: Promise<void> | undefined;
  let resourceSample: Promise<void> | undefined;
  const pendingSamples = new Set<Promise<void>>();

  // One held connection for the 2 s probe, not a new psql per probe (MYK9-3258).
  const connectionProbe = openPsqlSession(command, {
    timeoutMs: PSQL_ATTEMPT_TIMEOUT_MS,
    statementTimeoutMs: 10_000,
  });
  const connectionMisses = connectionMissTracker();
  const sampleConnections = () => {
    connectionAttempts += 1;
    if (connectionSample) {
      // A skipped scheduled observation is missing peak evidence, not a success.
      connectionMisses.miss('busy');
      return;
    }
    const task = connectionProbe
      .query(CONNECTION_ACTIVITY_SQL)
      .then(parseConnectionActivity)
      .then(activity => {
        connectionSuccesses += 1;
        connectionMisses.success(Date.now());
        peakConnections = Math.max(peakConnections, activity.connections);
        if (activity.active !== undefined) {
          peakActiveStatements = Math.max(peakActiveStatements ?? 0, activity.active);
          peakWaitingStatements = Math.max(peakWaitingStatements ?? 0, activity.waiting ?? 0);
        }
      })
      .catch((error: unknown) =>
        connectionMisses.miss(error instanceof PsqlSessionError ? error.kind : 'error')
      )
      .finally(() => {
        connectionSample = undefined;
        pendingSamples.delete(task);
      });
    connectionSample = task;
    pendingSamples.add(task);
  };

  // `rereadStale` is off for the stop-time read: stop must not wait on a re-read.
  const sampleResources = (rereadStale = true) => {
    resourceAttempts += 1;
    const slotStartedAt = Date.now();
    // Symmetric with sampleConnections. Two attempts at 15s each against a 60s
    // interval cannot overlap today, but that is arithmetic rather than a
    // guarantee, and the consequence would be silent: the block below is a
    // read-modify-write of previousResources across an await, so concurrent
    // samples would diff against the same baseline and double-count a window.
    if (resourceSample) {
      resourceFailures.push({ kind: 'transport', count: 1 });
      return;
    }
    const task = readResourceCountersWithRetry(env, () => {
      resourceRetries += 1;
    })
      .then(first =>
        // The Metrics API can hand back counters it already served: in the Dec 19
        // Micro run a slow read finished 48 s after the last one and nothing had
        // moved. Read once more, later in the same slot, before calling it lost.
        rereadStale &&
        !openingGap &&
        cpuCountersUnchanged(previousResources, first) &&
        resourceRereadFits(slotStartedAt, Date.now())
          ? rereadAfterStale(env, first, () => {
              staleRereads += 1;
            })
          : first
      )
      .then(counters => {
        const sampledAt = Date.now();
        if (openingGap) {
          const gap = openingGap;
          openingGap = undefined;
          const existing = resourceFailures.find(
            failure => failure.kind === gap.kind && failure.status === gap.status
          );
          if (existing) existing.count += 1;
          else resourceFailures.push(gap);
          previousResources = counters;
          previousResourceSampleAt = sampledAt;
          return;
        }
        const intervalSeconds = (sampledAt - previousResourceSampleAt) / 1_000;
        const utilization = resourceUtilization(previousResources, counters, intervalSeconds);
        const pressure = pressureInterval(previousResources, counters, sampledAt, intervalSeconds);
        pressureSeries.push(pressure);
        if (pressure.flags.includes('stale-cpu')) {
          // Unchanged counters carry no load information: recorded as a lost sample,
          // never as a healthy one.
          const existing = resourceFailures.find(failure => failure.kind === 'stale-counters');
          if (existing) existing.count += 1;
          else resourceFailures.push({ kind: 'stale-counters', count: 1 });
        } else {
          resourceSuccesses += 1;
        }
        if (pressure.flags.includes('stale-cpu')) {
          // No usable interval: n/a, not 0%, and the baseline stays put so the next
          // fresh read spans the whole stretch and is flagged as a gap.
          resourceSeries.push({
            atMs: sampledAt,
            intervalSeconds,
            cpuPercent: Number.NaN,
            ioPercent: Number.NaN,
          });
          return;
        }
        resourceSeries.push({ atMs: sampledAt, intervalSeconds, ...utilization });
        peakCpuPercent = maxFinite(peakCpuPercent, utilization.cpuPercent);
        peakIoPercent = maxFinite(peakIoPercent, utilization.ioPercent);
        previousResources = counters;
        previousResourceSampleAt = sampledAt;
      })
      .catch((error: unknown) => {
        const kind = error instanceof ResourceSampleError ? error.kind : 'transport';
        const status = error instanceof ResourceSampleError ? error.status : undefined;
        const existing = resourceFailures.find(
          failure => failure.kind === kind && failure.status === status
        );
        if (existing) existing.count += 1;
        else resourceFailures.push({ kind, ...(status !== undefined ? { status } : {}), count: 1 });
      })
      .finally(() => {
        resourceSample = undefined;
        pendingSamples.delete(task);
      });
    resourceSample = task;
    pendingSamples.add(task);
  };

  let connectionInterval: NodeJS.Timeout | undefined;
  let resourceInterval: NodeJS.Timeout | undefined;
  let begun = false;
  // The barrier re-read is on time only if it lands within a couple of seconds
  // of the barrier. A late or failed one leaves the first in-load interval
  // either missing its opening traffic or spanning pre-load idle time, so that
  // interval is reported as a missed sample instead of an in-load peak.
  const BARRIER_READ_TOLERANCE_MS = 2_000;
  // Why the opening interval cannot be trusted, kept as the barrier read's own
  // classification so a slow response is not reported as a network failure.
  let openingGap: ResourceSamplingFailure | undefined;
  const beginSampling = () => {
    begun = true;
    connectionMisses.start(Date.now());
    if (baselineAtBarrier) {
      const barrierAtMs = options.loadStartAtMs ?? Date.now();
      // Re-base the resource diff on the barrier itself. The pre-barrier read can
      // be a minute old, and diffing the first in-load sample against it would
      // average the idle lead into the first minute of load, the minute most
      // likely to peak. Uncounted; if it fails, the earlier baseline still holds.
      const rebase = readResourceCountersWithRetry(env)
        .then(counters => {
          previousResources = counters;
          previousResourceSampleAt = Date.now();
          if (previousResourceSampleAt - barrierAtMs > BARRIER_READ_TOLERANCE_MS) {
            openingGap = { kind: 'timeout', count: 1 };
          }
        })
        .catch((error: unknown) => {
          openingGap =
            error instanceof ResourceSampleError
              ? {
                  kind: error.kind,
                  ...(error.status !== undefined ? { status: error.status } : {}),
                  count: 1,
                }
              : { kind: 'transport', count: 1 };
        })
        .finally(() => pendingSamples.delete(rebase));
      pendingSamples.add(rebase);
    }
    sampleConnections();
    connectionInterval = setInterval(sampleConnections, 2_000);
    resourceInterval = setInterval(() => sampleResources(), RESOURCE_INTERVAL_MS);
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
      clearInterval(resourceInterval);
      stopPromise = (async () => {
        await Promise.all(pendingSamples);
        // Stopped before the barrier: only idle-project data exists, and it must
        // not read as complete coverage.
        if (begun || !baselineAtBarrier) {
          sampleConnections();
          sampleResources(false);
        }
        await Promise.all(pendingSamples);
        // Probes end here; the final statement reads below are not probe time.
        const samplingEndedAt = Date.now();
        connectionProbe.close();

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
        // For resources, a partial sample is retained as a lower-bound
        // measurement. loadEvaluation fails only when no valid resource sample
        // exists; the failure list remains in the artifact for diagnosis.
        //
        // Connections remain zero-tolerance. Probes run every 2s, so a single ~15s
        // psql stall costs ~7 consecutive skips out of ~450 attempts -- under 2%,
        // which no percentage bar catches -- and psql stalls precisely when the
        // pool is at its cap. The misses cluster on the breach they would hide,
        // and the gate only fails when connections EXCEED the cap, so tolerating
        // them is a silent pass on the capacity verdict itself.
        //
        // The retry above is the real fix for transient loss. This stays closed.
        const resourceSampling = {
          attempts: resourceAttempts,
          succeeded: resourceSuccesses,
          retried: resourceRetries,
          ...(staleRereads > 0 ? { staleRereads } : {}),
          failures: resourceFailures,
        };
        const connectionSampling = {
          attempts: connectionAttempts,
          succeeded: connectionSuccesses,
          ...connectionMisses.summary(samplingEndedAt),
        };
        return {
          ...summarizeObservedPeaks({
            peakCpuPercent,
            peakIoPercent,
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
          resourceSampling,
          connectionSampling,
          databaseActivity: {
            ...(peakActiveStatements !== undefined ? { peakActive: peakActiveStatements } : {}),
            ...(peakWaitingStatements !== undefined ? { peakWaiting: peakWaitingStatements } : {}),
            deltas: databaseCounterDeltas(initialDatabaseCounters, finalDatabaseCounters),
          },
          resourceSeries,
          pressureSeries,
          pressureSummary: summarizePressureSeries(pressureSeries),
          resourceSummary: summarizeResourceSeries(resourceSeries),
          // First-class so the summary and the no-verdict rule read one number.
          ...platformCoverage({ resourceSampling, connectionSampling }),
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

export function parsePrometheusResourceCounters(metrics: string): ResourceCounters {
  const cpuSecondsByMode = new Map<string, number>();
  const diskIoSecondsByDevice = new Map<string, number>();

  for (const line of metrics.split('\n')) {
    const parsed = parsePrometheusSample(line);
    if (!parsed) continue;
    if (parsed.name === 'node_cpu_seconds_total') {
      const mode = parsed.labels.get('mode');
      if (mode) {
        cpuSecondsByMode.set(mode, (cpuSecondsByMode.get(mode) ?? 0) + parsed.value);
      }
    } else if (parsed.name === 'node_disk_io_time_seconds_total') {
      const device = parsed.labels.get('device');
      if (device) diskIoSecondsByDevice.set(device, parsed.value);
    }
  }

  if (cpuSecondsByMode.size === 0 || diskIoSecondsByDevice.size === 0) {
    throw new Error('Supabase Metrics API response omitted CPU or disk IO counters.');
  }

  return { cpuSecondsByMode, diskIoSecondsByDevice };
}

export function resourceUtilization(
  previous: ResourceCounters,
  current: ResourceCounters,
  elapsedSeconds: number
): { cpuPercent: number; ioPercent: number } {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) {
    return { cpuPercent: Number.NaN, ioPercent: Number.NaN };
  }

  let totalCpuDelta = 0;
  let idleCpuDelta = 0;
  for (const [mode, value] of current.cpuSecondsByMode) {
    const delta = Math.max(0, value - (previous.cpuSecondsByMode.get(mode) ?? value));
    totalCpuDelta += delta;
    if (mode === 'idle') idleCpuDelta += delta;
  }

  let ioPercent = Number.NaN;
  for (const [device, value] of current.diskIoSecondsByDevice) {
    const previousValue = previous.diskIoSecondsByDevice.get(device);
    if (previousValue === undefined) continue;
    const devicePercent = (Math.max(0, value - previousValue) / elapsedSeconds) * 100;
    ioPercent = maxFinite(ioPercent, Math.min(100, devicePercent));
  }

  return {
    // Counters that did not advance say nothing about load. They used to read as
    // 0%, crediting a stale sample as a healthy one (MYK9-3223).
    cpuPercent:
      totalCpuDelta > 0
        ? Math.min(100, ((totalCpuDelta - idleCpuDelta) / totalCpuDelta) * 100)
        : Number.NaN,
    ioPercent,
  };
}

/**
 * One immediate retry on a transient failure. A dropped sample costs more than
 * itself: `previousResources` is only advanced on success, so the NEXT sample
 * spans 120 s instead of 60 s and averages away exactly the spike a peak exists
 * to catch. Run 33038456110 lost 3 of 14 samples to Metrics API timeouts and
 * with them the whole CPU/IO/connection picture.
 */
async function readResourceCountersWithRetry(
  env: NodeJS.ProcessEnv,
  onRetry: () => void = () => {}
): Promise<ResourceCounters> {
  try {
    return await readResourceCounters(env);
  } catch (error) {
    // Fail-closed classification: only an explicitly-classified transient kind
    // is retried. A missing project ref or service key throws a plain Error
    // before the fetch, and defaulting those to 'transport' would double the
    // cost of every sample on a misconfigured run for no possible benefit.
    if (!(error instanceof ResourceSampleError)) throw error;
    if (
      error.kind !== 'timeout' &&
      error.kind !== 'transport' &&
      !(error.kind === 'http' && isRetryableHttpStatus(error.status))
    ) {
      throw error;
    }
    onRetry();
    return await readResourceCounters(env);
  }
}

/** One later read after a stale answer; if it fails, the stale answer stands. */
async function rereadAfterStale(
  env: NodeJS.ProcessEnv,
  stale: ResourceCounters,
  onReread: () => void
): Promise<ResourceCounters> {
  await new Promise(resolve => setTimeout(resolve, STALE_REREAD_DELAY_MS));
  onReread();
  return readResourceCounters(env).catch(() => stale);
}

function isRetryableHttpStatus(status: number | undefined): boolean {
  return status === 408 || status === 429 || (status !== undefined && status >= 500);
}

/**
 * Run 48369516674 lost 12 of 14 Metrics API samples to timeouts with no record of
 * how long any attempt took, so "slow", "starved" and "blocked" were
 * indistinguishable. One log line per attempt (to the platform job log, not the
 * artifact) makes the next run answer it: compare with the 2 s connection probes,
 * which answered 100% of the time over the same window.
 */
function logMetricsAttempt(outcome: string, startedAt: number): void {
  console.warn(`[platform-sampler] metrics api ${outcome} after ${Date.now() - startedAt} ms`);
}

async function readResourceCounters(env: NodeJS.ProcessEnv): Promise<ResourceCounters> {
  const projectRef = env.LOAD_TEST_SUPABASE_PROJECT_REF;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!projectRef || !/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error('Missing or invalid Supabase project ref for Metrics API telemetry.');
  }
  if (!serviceKey) throw new Error('Missing Supabase Metrics API credential.');

  const authorization = Buffer.from(`username:${serviceKey}`).toString('base64');
  const startedAt = Date.now();
  try {
    const response = await fetch(
      `https://${projectRef}.supabase.co/customer/v1/privileged/metrics`,
      {
        headers: { Authorization: `Basic ${authorization}` },
        signal: AbortSignal.timeout(METRICS_ATTEMPT_TIMEOUT_MS),
      }
    );
    if (!response.ok) throw new ResourceSampleError('http', response.status);
    const text = await response.text();
    try {
      const counters = parsePrometheusResourceCounters(text);
      logMetricsAttempt('ok', startedAt);
      return { ...counters, pressure: parsePressureCounters(text) };
    } catch {
      logMetricsAttempt('invalid-counters', startedAt);
      throw new ResourceSampleError('invalid-counters');
    }
  } catch (error) {
    if (error instanceof ResourceSampleError) {
      if (error.kind !== 'invalid-counters') {
        logMetricsAttempt(`${error.kind}${error.status ? ` ${error.status}` : ''}`, startedAt);
      }
      throw error;
    }
    logMetricsAttempt(error instanceof Error ? error.name : 'unknown', startedAt);
    throw new ResourceSampleError(
      error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)
        ? 'timeout'
        : 'transport'
    );
  }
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

function parsePrometheusSample(
  line: string
): { name: string; labels: ReadonlyMap<string, string>; value: number } | undefined {
  const match = line.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*)\{([^}]*)\}\s+(\S+)$/);
  if (!match) return undefined;
  const value = Number(match[3]);
  if (!Number.isFinite(value)) return undefined;
  const labels = new Map<string, string>();
  for (const label of match[2].matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:\\.|[^"])*)"/g)) {
    labels.set(label[1], label[2]);
  }
  return { name: match[1], labels, value };
}

function maxFinite(left: number, right: number): number {
  if (!Number.isFinite(left)) return right;
  if (!Number.isFinite(right)) return left;
  return Math.max(left, right);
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
