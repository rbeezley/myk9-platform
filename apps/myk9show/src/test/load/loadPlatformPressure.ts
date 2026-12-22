/**
 * Memory, swap, CPU-versus-disk-wait and disk telemetry for the load rehearsal
 * (MYK9-3223).
 *
 * The raw `cpuPercent` gate field counts every non-idle mode, so disk-wait time
 * (iowait) reads as processor use. Run 50378802174 reported 99.8% CPU while the
 * instance was swapping, and nothing in the evidence could say whether the
 * processors or the memory and disk were the bottleneck. Everything here comes
 * from the same Metrics API response the sampler already reads, so it adds no
 * request. The raw comparison field is unchanged; this is diagnostic only.
 */

const MIB = 1024 * 1024;
const DEFAULT_NOMINAL_INTERVAL_SECONDS = 60;
/** An interval this many times the nominal one means at least one sample was lost. */
const GAP_FACTOR = 1.5;

export interface DiskCounters {
  readonly readBytes?: number;
  readonly writtenBytes?: number;
  readonly ioSeconds?: number;
}

/** Counters that are not CPU modes. A field is absent when the response omitted it. */
export interface PressureCounters {
  readonly memTotalBytes?: number;
  readonly memAvailableBytes?: number;
  readonly committedBytes?: number;
  readonly swapTotalBytes?: number;
  readonly swapFreeBytes?: number;
  readonly pagesSwappedIn?: number;
  readonly pagesSwappedOut?: number;
  readonly majorFaults?: number;
  readonly oomKills?: number;
  readonly diskByDevice: ReadonlyMap<string, DiskCounters>;
}

export interface CpuModeCounters {
  readonly cpuSecondsByMode: ReadonlyMap<string, number>;
}

export type PressureFlag = 'stale-cpu' | 'counter-reset' | 'gap' | 'missing-metrics';

export interface PlatformPressureSample {
  /** End of the interval, epoch ms. */
  readonly atMs: number;
  readonly intervalSeconds: number;
  /** Share of all CPU time spent running work: user, system, nice, irq, softirq. */
  readonly cpuExecutionPercent: number | null;
  readonly cpuUserPercent: number | null;
  readonly cpuSystemPercent: number | null;
  /** Waiting on disk. Part of the raw `cpuPercent` gate field, but not processor work. */
  readonly cpuIowaitPercent: number | null;
  /** Taken by the hypervisor on shared-core tiers. */
  readonly cpuStealPercent: number | null;
  readonly memAvailableMb: number | null;
  readonly memUsedMb: number | null;
  readonly memCommittedMb: number | null;
  readonly swapUsedMb: number | null;
  readonly swapInPagesPerSec: number | null;
  readonly swapOutPagesPerSec: number | null;
  readonly majorFaultsPerSec: number | null;
  /** Kills during the interval; any non-zero value is an out-of-memory event. */
  readonly oomKills: number | null;
  /** Busiest device (most I/O time) in the interval. */
  readonly diskReadMbPerSec: number | null;
  readonly diskWriteMbPerSec: number | null;
  readonly flags: readonly PressureFlag[];
}

export interface PlatformMemoryReading {
  readonly atMs: number;
  readonly memAvailableMb: number | null;
  readonly memCommittedMb: number | null;
  readonly swapUsedMb: number | null;
}

/** The memory gauges at one instant; undefined when the response carried none. */
export function memoryReading(
  counters: PressureCounters | undefined,
  atMs: number
): PlatformMemoryReading | undefined {
  if (!counters) return undefined;
  const { swapTotalBytes, swapFreeBytes } = counters;
  const reading = {
    atMs,
    memAvailableMb: megabytes(counters.memAvailableBytes),
    memCommittedMb: megabytes(counters.committedBytes),
    swapUsedMb: megabytes(
      swapTotalBytes === undefined || swapFreeBytes === undefined
        ? undefined
        : swapTotalBytes - swapFreeBytes
    ),
  };
  const gauges = [reading.memAvailableMb, reading.memCommittedMb, reading.swapUsedMb];
  return gauges.some(value => value !== null) ? reading : undefined;
}

export interface PlatformPressureSummary {
  readonly samples: number;
  readonly cpuExecutionPeakPercent: number | null;
  readonly cpuIowaitPeakPercent: number | null;
  readonly cpuStealPeakPercent: number | null;
  readonly memAvailableMinMb: number | null;
  readonly memCommittedPeakMb: number | null;
  readonly swapUsedPeakMb: number | null;
  readonly swapInPeakPagesPerSec: number | null;
  readonly swapOutPeakPagesPerSec: number | null;
  readonly majorFaultsPeakPerSec: number | null;
  /** Null when no sample could read the counter: unknown is not zero. */
  readonly oomKills: number | null;
  readonly diskReadPeakMbPerSec: number | null;
  readonly diskWritePeakMbPerSec: number | null;
  readonly staleSamples: number;
  readonly counterResetSamples: number;
  readonly gapSamples: number;
  readonly missingMetricSamples: number;
}

const SCALAR_METRICS: Readonly<Record<string, keyof Omit<PressureCounters, 'diskByDevice'>>> = {
  node_memory_MemTotal_bytes: 'memTotalBytes',
  node_memory_MemAvailable_bytes: 'memAvailableBytes',
  node_memory_Committed_AS_bytes: 'committedBytes',
  node_memory_SwapTotal_bytes: 'swapTotalBytes',
  node_memory_SwapFree_bytes: 'swapFreeBytes',
  node_vmstat_pswpin: 'pagesSwappedIn',
  node_vmstat_pswpout: 'pagesSwappedOut',
  node_vmstat_pgmajfault: 'majorFaults',
  node_vmstat_oom_kill: 'oomKills',
};

const DISK_METRICS: Readonly<Record<string, keyof DiskCounters>> = {
  node_disk_read_bytes_total: 'readBytes',
  node_disk_written_bytes_total: 'writtenBytes',
  node_disk_io_time_seconds_total: 'ioSeconds',
};

const SAMPLE_LINE = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{([^}]*)\})?\s+(\S+)$/;

/** Reads the non-CPU counters from a Prometheus text response. Never throws. */
export function parsePressureCounters(metrics: string): PressureCounters {
  const scalars: Partial<Record<keyof Omit<PressureCounters, 'diskByDevice'>, number>> = {};
  const disks = new Map<string, { -readonly [K in keyof DiskCounters]: DiskCounters[K] }>();
  for (const line of metrics.split('\n')) {
    const match = line.match(SAMPLE_LINE);
    if (!match) continue;
    const value = Number(match[3]);
    if (!Number.isFinite(value)) continue;
    const scalar = SCALAR_METRICS[match[1]];
    if (scalar) {
      scalars[scalar] = value;
      continue;
    }
    const diskField = DISK_METRICS[match[1]];
    const device = match[2]?.match(/(?:^|,)device="((?:\\.|[^"])*)"/)?.[1];
    if (diskField && device) {
      const entry = disks.get(device) ?? {};
      entry[diskField] = value;
      disks.set(device, entry);
    }
  }
  return { ...scalars, diskByDevice: disks };
}

function rate(delta: number | null, seconds: number): number | null {
  return delta === null ? null : delta / seconds;
}

interface Delta {
  value: number | null;
  reset: boolean;
  missing: boolean;
}

function counterDelta(previous: number | undefined, current: number | undefined): Delta {
  if (previous === undefined || current === undefined) {
    return { value: null, reset: false, missing: true };
  }
  // A counter that went backwards was reset (reboot, restart). The interval's
  // rate is unknowable, and a negative or clamped-to-zero rate would read as calm.
  if (current < previous) return { value: null, reset: true, missing: false };
  return { value: current - previous, reset: false, missing: false };
}

function megabytes(bytes: number | undefined): number | null {
  return bytes === undefined ? null : Math.round((bytes / MIB) * 10) / 10;
}

function round1(value: number | null): number | null {
  return value === null ? null : Math.round(value * 10) / 10;
}

function cpuShares(previous: CpuModeCounters, current: CpuModeCounters) {
  let total = 0;
  const byMode = new Map<string, number>();
  let reset = false;
  for (const [mode, value] of current.cpuSecondsByMode) {
    const before = previous.cpuSecondsByMode.get(mode);
    if (before === undefined) continue;
    if (value < before) {
      reset = true;
      continue;
    }
    byMode.set(mode, value - before);
    total += value - before;
  }
  return { total, byMode, reset };
}

/**
 * True when no CPU time advanced between two reads: the Metrics API answered with
 * the counters it already gave. Such a read says nothing about load (MYK9-3223).
 */
export function cpuCountersUnchanged(previous: CpuModeCounters, current: CpuModeCounters): boolean {
  const cpu = cpuShares(previous, current);
  return !cpu.reset && cpu.total <= 0;
}

export function pressureInterval(
  previous: CpuModeCounters & { pressure?: PressureCounters },
  current: CpuModeCounters & { pressure?: PressureCounters },
  atMs: number,
  intervalSeconds: number,
  nominalIntervalSeconds = DEFAULT_NOMINAL_INTERVAL_SECONDS
): PlatformPressureSample {
  const flags = new Set<PressureFlag>();
  const cpu = cpuShares(previous, current);
  if (cpu.reset) flags.add('counter-reset');
  // No CPU time advanced at all: the counters did not move, so the interval says
  // nothing about load. Reporting it as 0% would credit a stale read as healthy.
  // A reset is a different problem (the instance restarted), not a stale read.
  const stale = !cpu.reset && cpu.total <= 0;
  if (stale) flags.add('stale-cpu');
  if (intervalSeconds > nominalIntervalSeconds * GAP_FACTOR) flags.add('gap');
  // One rule for a stale interval: it observed nothing, so every field is unknown.
  // Gauges would repeat a frozen scrape, and a delta would be counted again by the
  // next fresh read, which spans this stretch because the baseline does not advance.
  if (stale) {
    return {
      atMs,
      intervalSeconds,
      cpuExecutionPercent: null,
      cpuUserPercent: null,
      cpuSystemPercent: null,
      cpuIowaitPercent: null,
      cpuStealPercent: null,
      memAvailableMb: null,
      memUsedMb: null,
      memCommittedMb: null,
      swapUsedMb: null,
      swapInPagesPerSec: null,
      swapOutPagesPerSec: null,
      majorFaultsPerSec: null,
      oomKills: null,
      diskReadMbPerSec: null,
      diskWriteMbPerSec: null,
      flags: [...flags],
    };
  }
  const share = (...modes: string[]) =>
    stale || cpu.reset
      ? null
      : round1(
          (modes.reduce((sum, mode) => sum + (cpu.byMode.get(mode) ?? 0), 0) / cpu.total) * 100
        );

  const before = previous.pressure;
  const after = current.pressure;
  // A stale interval carries no rates: a 0 would dilute means and hide the load.
  const usable = !stale && Number.isFinite(intervalSeconds) && intervalSeconds > 0;
  const seconds = usable ? intervalSeconds : Number.NaN;
  let missing = !before || !after;
  const delta = (field: keyof Omit<PressureCounters, 'diskByDevice'>): Delta => {
    const result = counterDelta(before?.[field], after?.[field]);
    if (result.reset) flags.add('counter-reset');
    if (result.missing) missing = true;
    return result;
  };
  const swapIn = delta('pagesSwappedIn');
  const swapOut = delta('pagesSwappedOut');
  const majorFaults = delta('majorFaults');
  const oom = delta('oomKills');

  let diskRead: number | null = null;
  let diskWrite: number | null = null;
  let busiestIoSeconds = -1;
  let diskReset = false;
  for (const [device, now] of after?.diskByDevice ?? []) {
    const then = before?.diskByDevice.get(device);
    const io = counterDelta(then?.ioSeconds, now.ioSeconds);
    const read = counterDelta(then?.readBytes, now.readBytes);
    const written = counterDelta(then?.writtenBytes, now.writtenBytes);
    if (io.reset || read.reset || written.reset) {
      flags.add('counter-reset');
      diskReset = true;
    }
    if (io.value === null || read.value === null || written.value === null) continue;
    if (io.value > busiestIoSeconds) {
      busiestIoSeconds = io.value;
      diskRead = usable ? read.value / MIB / seconds : null;
      diskWrite = usable ? written.value / MIB / seconds : null;
    }
  }
  if (busiestIoSeconds < 0 && !diskReset) missing = true;

  const swapUsedBytes =
    after?.swapTotalBytes !== undefined && after.swapFreeBytes !== undefined
      ? after.swapTotalBytes - after.swapFreeBytes
      : undefined;
  const memUsedBytes =
    after?.memTotalBytes !== undefined && after.memAvailableBytes !== undefined
      ? after.memTotalBytes - after.memAvailableBytes
      : undefined;
  if (
    after === undefined ||
    swapUsedBytes === undefined ||
    memUsedBytes === undefined ||
    after.committedBytes === undefined
  ) {
    missing = true;
  }
  if (missing) flags.add('missing-metrics');

  return {
    atMs,
    intervalSeconds,
    cpuExecutionPercent: share('user', 'system', 'nice', 'irq', 'softirq'),
    cpuUserPercent: share('user'),
    cpuSystemPercent: share('system'),
    cpuIowaitPercent: share('iowait'),
    cpuStealPercent: share('steal'),
    memAvailableMb: megabytes(after?.memAvailableBytes),
    memUsedMb: megabytes(memUsedBytes),
    memCommittedMb: megabytes(after?.committedBytes),
    swapUsedMb: megabytes(swapUsedBytes),
    swapInPagesPerSec: round1(usable ? rate(swapIn.value, seconds) : null),
    swapOutPagesPerSec: round1(usable ? rate(swapOut.value, seconds) : null),
    majorFaultsPerSec: round1(usable ? rate(majorFaults.value, seconds) : null),
    oomKills: oom.value,
    diskReadMbPerSec: round1(diskRead),
    diskWriteMbPerSec: round1(diskWrite),
    flags: [...flags],
  };
}

function peak(values: readonly (number | null)[]): number | null {
  const finite = values.filter(
    (value): value is number => value !== null && Number.isFinite(value)
  );
  return finite.length === 0 ? null : Math.max(...finite);
}

function low(values: readonly (number | null)[]): number | null {
  const finite = values.filter(
    (value): value is number => value !== null && Number.isFinite(value)
  );
  return finite.length === 0 ? null : Math.min(...finite);
}

export function summarizePressureSeries(
  series: readonly PlatformPressureSample[] | undefined
): PlatformPressureSummary | undefined {
  if (!series || series.length === 0) return undefined;
  const count = (flag: PressureFlag) => series.filter(sample => sample.flags.includes(flag)).length;
  return {
    samples: series.length,
    cpuExecutionPeakPercent: peak(series.map(s => s.cpuExecutionPercent)),
    cpuIowaitPeakPercent: peak(series.map(s => s.cpuIowaitPercent)),
    cpuStealPeakPercent: peak(series.map(s => s.cpuStealPercent)),
    memAvailableMinMb: low(series.map(s => s.memAvailableMb)),
    memCommittedPeakMb: peak(series.map(s => s.memCommittedMb)),
    swapUsedPeakMb: peak(series.map(s => s.swapUsedMb)),
    swapInPeakPagesPerSec: peak(series.map(s => s.swapInPagesPerSec)),
    swapOutPeakPagesPerSec: peak(series.map(s => s.swapOutPagesPerSec)),
    majorFaultsPeakPerSec: peak(series.map(s => s.majorFaultsPerSec)),
    oomKills: series.some(sample => Number.isFinite(sample.oomKills))
      ? series.reduce((sum, sample) => sum + (sample.oomKills ?? 0), 0)
      : null,
    diskReadPeakMbPerSec: peak(series.map(s => s.diskReadMbPerSec)),
    diskWritePeakMbPerSec: peak(series.map(s => s.diskWriteMbPerSec)),
    staleSamples: count('stale-cpu'),
    counterResetSamples: count('counter-reset'),
    gapSamples: count('gap'),
    missingMetricSamples: count('missing-metrics'),
  };
}

function cell(value: number | null | undefined, unit = ''): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}${unit}` : 'n/a';
}

/** Markdown for the evidence report. Always present, even when nothing landed. */
export function renderPressureEvidence(
  series: readonly PlatformPressureSample[] | undefined,
  startAtMs?: number
): string {
  const summary = summarizePressureSeries(series);
  if (!summary || !series) {
    return '- Memory, swap and disk series: missing (no sample landed)';
  }
  const origin = startAtMs ?? series[0].atMs;
  const rows = series.map(sample => {
    const offset = Math.round((sample.atMs - origin) / 1_000);
    const flags = sample.flags.length > 0 ? sample.flags.join(', ') : '';
    return `| ${offset >= 0 ? '+' : ''}${offset} s | ${Math.round(sample.intervalSeconds)} s | ${cell(sample.cpuExecutionPercent, '%')} | ${cell(sample.cpuIowaitPercent, '%')} | ${cell(sample.cpuStealPercent, '%')} | ${cell(sample.memAvailableMb)} | ${cell(sample.swapUsedMb)} | ${cell(sample.swapInPagesPerSec)} / ${cell(sample.swapOutPagesPerSec)} | ${cell(sample.majorFaultsPerSec)} | ${cell(sample.diskReadMbPerSec)} / ${cell(sample.diskWriteMbPerSec)} | ${cell(sample.oomKills)} | ${flags} |`;
  });
  const lost =
    summary.staleSamples +
    summary.gapSamples +
    summary.missingMetricSamples +
    summary.counterResetSamples;
  return [
    `- CPU executing (user+system) peak / disk-wait (iowait) peak / hypervisor steal peak: ${cell(summary.cpuExecutionPeakPercent, '%')} / ${cell(summary.cpuIowaitPeakPercent, '%')} / ${cell(summary.cpuStealPeakPercent, '%')}`,
    `- Memory available minimum / committed peak: ${cell(summary.memAvailableMinMb, ' MB')} / ${cell(summary.memCommittedPeakMb, ' MB')}`,
    `- Swap used peak / swap-in peak / swap-out peak: ${cell(summary.swapUsedPeakMb, ' MB')} / ${cell(summary.swapInPeakPagesPerSec, ' pages/s')} / ${cell(summary.swapOutPeakPagesPerSec, ' pages/s')}`,
    `- Major page faults peak: ${cell(summary.majorFaultsPeakPerSec, '/s')}; out-of-memory kills: ${cell(summary.oomKills)}`,
    `- Disk read / write peak (busiest device): ${cell(summary.diskReadPeakMbPerSec, ' MB/s')} / ${cell(summary.diskWritePeakMbPerSec, ' MB/s')}`,
    `- Telemetry quality: ${summary.samples} samples; ${summary.staleSamples} stale CPU (not credited as healthy), ${summary.gapSamples} after a lost sample, ${summary.missingMetricSamples} missing metrics, ${summary.counterResetSamples} counter resets${lost > 0 ? ' — read the peaks above as lower bounds' : ''}`,
    '',
    '| Sample end (from load start) | Interval | CPU executing | Disk wait | Steal | Mem available (MB) | Swap used (MB) | Swap in / out (pages/s) | Major faults/s | Disk read / write (MB/s) | OOM kills | Flags |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

/** What the instance already had in use before load, to compare the peaks against. */
export function renderPreLoadMemory(reading: PlatformMemoryReading | undefined): string {
  if (!reading) return '- Memory and swap before load: missing';
  return `- Memory and swap before load: ${cell(reading.memAvailableMb, ' MB')} available, ${cell(reading.memCommittedMb, ' MB')} committed, ${cell(reading.swapUsedMb, ' MB')} swap used`;
}

/** One step-summary row: whether the instance was executing, waiting on disk, or swapping. */
export function pressureSummaryRow(summary: PlatformPressureSummary | undefined): string {
  if (!summary) return '| CPU executing / disk wait / swap peak | missing |';
  const lowerBound =
    summary.staleSamples + summary.gapSamples + summary.missingMetricSamples > 0
      ? ' (lower bounds, some samples lost)'
      : '';
  return `| CPU executing / disk wait peak, memory available min, swap used peak, OOM kills | ${cell(summary.cpuExecutionPeakPercent, '%')} / ${cell(summary.cpuIowaitPeakPercent, '%')}, ${cell(summary.memAvailableMinMb, ' MB')}, ${cell(summary.swapUsedPeakMb, ' MB')}, ${cell(summary.oomKills)}${lowerBound} |`;
}
