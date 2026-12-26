/**
 * The sampler's CPU, I/O, memory and swap stream, from the Supabase Metrics API.
 *
 * Supabase refreshes those counters once a minute. Reading them once a minute beat
 * against that refresh: at 50 users (run 50942893456) every answer came back in
 * under half a second, yet 9 of 13 repeated the previous scrape and 4 were counted
 * lost (MYK9-3353). So it polls faster than the refresh and closes an interval only
 * when the counters have moved. A repeat is not a loss: the counters are
 * cumulative, so the next new scrape still covers that time.
 */
import type { PlatformObservation, ResourceSamplingFailure } from './loadEvaluation';
import {
  cpuCountersUnchanged,
  parsePressureCounters,
  pressureInterval,
  type PlatformPressureSample,
  type PressureCounters,
} from './loadPlatformPressure';
import type { PlatformResourceSample } from './loadPlatformResources';
import {
  measuredSlots,
  RESOURCE_POLL_MS,
  scrapeSeconds,
  type ObservedInterval,
} from './loadPlatformSamplingPlan';
import { parseApiPoolMax } from './loadPlatformConnections';
import { METRICS_ATTEMPT_TIMEOUT_MS } from './loadPlatformWindow';

class ResourceSampleError extends Error {
  constructor(
    readonly kind: ResourceSamplingFailure['kind'],
    readonly status?: number
  ) {
    super(`Platform resource sample failed: ${kind}`);
  }
}

export interface ResourceCounters {
  cpuSecondsByMode: ReadonlyMap<string, number>;
  diskIoSecondsByDevice: ReadonlyMap<string, number>;
  /** How many processors the CPU seconds are summed over. */
  cpuCount?: number;
  /** Memory, swap and disk counters from the same response (MYK9-3223). */
  pressure?: PressureCounters;
  /** PostgREST's configured pool size, when the response carries it (MYK9-3608). */
  apiPoolMax?: number;
}

export function parsePrometheusResourceCounters(metrics: string): ResourceCounters {
  const cpuSecondsByMode = new Map<string, number>();
  const diskIoSecondsByDevice = new Map<string, number>();
  const cpus = new Set<string>();

  for (const line of metrics.split('\n')) {
    const parsed = parsePrometheusSample(line);
    if (!parsed) continue;
    if (parsed.name === 'node_cpu_seconds_total') {
      const mode = parsed.labels.get('mode');
      if (mode) {
        cpus.add(parsed.labels.get('cpu') ?? '');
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

  return { cpuSecondsByMode, diskIoSecondsByDevice, cpuCount: cpus.size };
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

/**
 * One immediate retry on a transient failure. A dropped sample costs more than
 * itself: `previousResources` is only advanced on success, so the NEXT sample
 * spans 120 s instead of 60 s and averages away exactly the spike a peak exists
 * to catch. Run 33038456110 lost 3 of 14 samples to Metrics API timeouts and
 * with them the whole CPU/IO/connection picture.
 */
export async function readResourceCountersWithRetry(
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
      return {
        ...counters,
        pressure: parsePressureCounters(text),
        apiPoolMax: parseApiPoolMax(text),
      };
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

export interface ResourceStreamResult {
  sampling: NonNullable<PlatformObservation['resourceSampling']>;
  resourceSeries: PlatformResourceSample[];
  pressureSeries: PlatformPressureSample[];
  peakCpuPercent: number;
  peakIoPercent: number;
}

/**
 * `initial` is the baseline the sampler already read. With a barrier it is re-read
 * there, so the idle lead is not averaged into the first interval of load.
 */
export function createResourceStream(
  env: NodeJS.ProcessEnv,
  initial: ResourceCounters,
  initialAtMs: number
) {
  const failures: ResourceSamplingFailure[] = [];
  const resourceSeries: PlatformResourceSample[] = [];
  const pressureSeries: PlatformPressureSample[] = [];
  const intervals: ObservedInterval[] = [];
  let previous = initial;
  let previousAt = initialAtMs;
  let windowStartMs: number | undefined;
  // Set when the barrier read failed: `previous` still predates the barrier, so the
  // first new scrape only re-bases and the opening stretch stays unmeasured.
  let rebaseOnly = false;
  let retried = 0;
  let repeated = 0;
  let peakCpuPercent = Number.NaN;
  let peakIoPercent = Number.NaN;
  let inFlight: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;

  const recordFailure = (error: unknown) => {
    const kind = error instanceof ResourceSampleError ? error.kind : 'transport';
    const status = error instanceof ResourceSampleError ? error.status : undefined;
    const existing = failures.find(failure => failure.kind === kind && failure.status === status);
    if (existing) existing.count += 1;
    else failures.push({ kind, ...(status !== undefined ? { status } : {}), count: 1 });
  };

  const read = () =>
    readResourceCountersWithRetry(env, () => {
      retried += 1;
    });

  const observe = (counters: ResourceCounters) => {
    const observedAt = Date.now();
    if (cpuCountersUnchanged(previous, counters)) {
      repeated += 1;
      return;
    }
    if (rebaseOnly) {
      rebaseOnly = false;
    } else {
      const seconds = scrapeSeconds(previous, counters, (observedAt - previousAt) / 1_000);
      const utilization = resourceUtilization(previous, counters, seconds);
      // A restart between scrapes leaves no CPU figure: that time was not measured.
      if (Number.isFinite(utilization.cpuPercent)) {
        intervals.push({ fromMs: previousAt, toMs: observedAt, seconds });
      }
      resourceSeries.push({ atMs: observedAt, intervalSeconds: seconds, ...utilization });
      pressureSeries.push(pressureInterval(previous, counters, observedAt, seconds));
      peakCpuPercent = maxFinite(peakCpuPercent, utilization.cpuPercent);
      peakIoPercent = maxFinite(peakIoPercent, utilization.ioPercent);
    }
    previous = counters;
    previousAt = observedAt;
  };

  // One read at a time: overlapping reads would diff against the same baseline.
  const poll = () => {
    inFlight ??= read()
      .then(observe)
      .catch(recordFailure)
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  };

  return {
    start(barrierAtMs: number | undefined) {
      windowStartMs = barrierAtMs ?? initialAtMs;
      if (barrierAtMs !== undefined) {
        inFlight = read()
          .then(counters => {
            previous = counters;
            previousAt = Date.now();
          })
          .catch((error: unknown) => {
            rebaseOnly = true;
            recordFailure(error);
          })
          .finally(() => {
            inFlight = undefined;
          });
      }
      timer = setInterval(() => void poll(), RESOURCE_POLL_MS);
    },
    /** `takeFinalRead` is false when load never started. */
    async stop(takeFinalRead: boolean): Promise<ResourceStreamResult> {
      const windowEndMs = Date.now();
      clearInterval(timer);
      await inFlight;
      if (takeFinalRead) await poll();
      return {
        sampling: {
          ...measuredSlots(intervals, windowStartMs, windowEndMs),
          retried,
          ...(repeated > 0 ? { repeatedScrapes: repeated } : {}),
          failures,
        },
        resourceSeries,
        pressureSeries,
        peakCpuPercent,
        peakIoPercent,
      };
    },
  };
}
function maxFinite(left: number, right: number): number {
  if (!Number.isFinite(left)) return right;
  if (!Number.isFinite(right)) return left;
  return Math.max(left, right);
}
