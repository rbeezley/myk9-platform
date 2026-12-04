/**
 * Supabase CPU and I/O as a time series, carried in the aggregate evidence
 * (MYK9-126: complete platform evidence).
 *
 * The gate already reads the peaks. A peak alone cannot say whether the instance
 * sat saturated for the whole window or spiked once, nor line up with the
 * latency, queue and connection evidence beside it. Each sample is the average
 * utilization over the interval since the previous sample, so it is kept with
 * its end time and interval length.
 */

export interface PlatformResourceSample {
  /** End of the interval, epoch ms. */
  readonly atMs: number;
  /** Length of the interval the utilization averages over, in seconds. */
  readonly intervalSeconds: number;
  readonly cpuPercent: number;
  readonly ioPercent: number;
}

export interface PlatformResourceSummary {
  readonly samples: number;
  readonly cpuMeanPercent: number;
  readonly cpuP95Percent: number;
  readonly cpuPeakPercent: number;
  readonly ioMeanPercent: number;
  readonly ioP95Percent: number;
  readonly ioPeakPercent: number;
  /** Samples at or above 90% CPU: how long the instance spent saturated. */
  readonly cpuSaturatedSamples: number;
}

const SATURATED_CPU_PERCENT = 90;

/** A sample that could not be computed (NaN, or null after JSON) is n/a, never 0%. */
function cell(value: number | null): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${round(value)}%` : 'n/a';
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function nearestRankP95(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)];
}

function finiteValues(series: readonly PlatformResourceSample[], key: 'cpuPercent' | 'ioPercent') {
  return series.map(sample => sample[key]).filter(value => Number.isFinite(value) && value >= 0);
}

/** Undefined when no sample landed; a missing summary is reported as missing. */
export function summarizeResourceSeries(
  series: readonly PlatformResourceSample[] | undefined
): PlatformResourceSummary | undefined {
  const cpu = finiteValues(series ?? [], 'cpuPercent');
  const io = finiteValues(series ?? [], 'ioPercent');
  if (cpu.length === 0 || io.length === 0) return undefined;
  const mean = (values: readonly number[]) =>
    values.reduce((total, value) => total + value, 0) / values.length;
  return {
    samples: Math.min(cpu.length, io.length),
    cpuMeanPercent: round(mean(cpu)),
    cpuP95Percent: round(nearestRankP95(cpu)),
    cpuPeakPercent: round(Math.max(...cpu)),
    ioMeanPercent: round(mean(io)),
    ioP95Percent: round(nearestRankP95(io)),
    ioPeakPercent: round(Math.max(...io)),
    cpuSaturatedSamples: cpu.filter(value => value >= SATURATED_CPU_PERCENT).length,
  };
}

/** Markdown lines for the evidence report. Always present, even when missing. */
export function renderResourceEvidence(
  series: readonly PlatformResourceSample[] | undefined,
  startAtMs?: number
): string {
  const summary = summarizeResourceSeries(series);
  if (!summary || !series) {
    return '- Supabase CPU/IO series: missing (no resource sample landed)';
  }
  const origin = startAtMs ?? series[0].atMs;
  const rows = series.map(sample => {
    const offset = Math.round((sample.atMs - origin) / 1_000);
    return `| ${offset >= 0 ? '+' : ''}${offset} s | ${Math.round(sample.intervalSeconds)} s | ${cell(sample.cpuPercent)} | ${cell(sample.ioPercent)} |`;
  });
  return [
    `- Supabase CPU mean / p95 / peak: ${summary.cpuMeanPercent} / ${summary.cpuP95Percent} / ${summary.cpuPeakPercent}% (${summary.cpuSaturatedSamples} of ${summary.samples} samples at or above ${SATURATED_CPU_PERCENT}%)`,
    `- Supabase IO mean / p95 / peak: ${summary.ioMeanPercent} / ${summary.ioP95Percent} / ${summary.ioPeakPercent}%`,
    '',
    '| Sample end (from load start) | Interval | CPU | IO |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}
