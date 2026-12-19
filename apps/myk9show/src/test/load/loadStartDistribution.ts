/**
 * How the sessions actually started (MYK9-3223).
 *
 * Run 50378802174 was described as 50 simultaneous users, but its 40 browsers
 * started over 117.6 s (the scenario ramp) and its 10 virtual readers started at
 * the barrier, all from data already downloaded. This reports the measured
 * distribution, per kind of session, so a run can no longer be read as a
 * stronger start than it was. `LOAD_TEST_START_MODE=simultaneous` is the
 * separate scenario that starts every browser at the barrier; the default
 * ramped start is unchanged so runs stay comparable with history.
 */
import type { LoadSessionActivityInterval, LoadSessionOrigin } from './loadSessionLifecycle';

export type LoadStartMode = 'ramped' | 'simultaneous';

/** Fails closed: a typo must not silently run the other scenario. */
export function loadStartMode(env: NodeJS.ProcessEnv): LoadStartMode {
  const value = env.LOAD_TEST_START_MODE;
  if (value === undefined || value === '' || value === 'ramped') return 'ramped';
  if (value === 'simultaneous') return 'simultaneous';
  throw new Error(`LOAD_TEST_START_MODE must be "ramped" or "simultaneous", got "${value}".`);
}

export function startsSimultaneously(env: NodeJS.ProcessEnv): boolean {
  return loadStartMode(env) === 'simultaneous';
}

export interface StartGroupDistribution {
  readonly count: number;
  /** Seconds after the earliest start of any session. */
  readonly firstOffsetSeconds: number;
  readonly lastOffsetSeconds: number;
  readonly p50OffsetSeconds: number;
  readonly p95OffsetSeconds: number;
  /** Mean seconds between consecutive starts; 0 for a single session. */
  readonly meanGapSeconds: number;
}

export interface StartDistribution {
  readonly browser?: StartGroupDistribution;
  readonly virtual?: StartGroupDistribution;
  /** Starts with no recorded origin (artifacts written before MYK9-3223). */
  readonly unattributed?: StartGroupDistribution;
}

/** Browsers starting inside this window count as one instant. */
export const SIMULTANEOUS_START_WINDOW_SECONDS = 5;

function nearestRank(sorted: readonly number[], fraction: number): number {
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function group(starts: readonly number[], originMs: number): StartGroupDistribution | undefined {
  if (starts.length === 0) return undefined;
  const offsets = starts.map(start => (start - originMs) / 1_000).sort((a, b) => a - b);
  const first = offsets[0];
  const last = offsets[offsets.length - 1];
  return {
    count: offsets.length,
    firstOffsetSeconds: round1(first),
    lastOffsetSeconds: round1(last),
    p50OffsetSeconds: round1(nearestRank(offsets, 0.5)),
    p95OffsetSeconds: round1(nearestRank(offsets, 0.95)),
    meanGapSeconds: offsets.length > 1 ? round1((last - first) / (offsets.length - 1)) : 0,
  };
}

export function summarizeStartDistribution(
  intervals: readonly LoadSessionActivityInterval[] | undefined
): StartDistribution | undefined {
  const usable = (intervals ?? []).filter(interval => Number.isFinite(interval.startedAtMs));
  if (usable.length === 0) return undefined;
  const originMs = Math.min(...usable.map(interval => interval.startedAtMs));
  const startsOf = (origin: LoadSessionOrigin | undefined) =>
    usable.filter(interval => interval.origin === origin).map(interval => interval.startedAtMs);
  return {
    browser: group(startsOf('browser'), originMs),
    virtual: group(startsOf('virtual'), originMs),
    unattributed: group(startsOf(undefined), originMs),
  };
}

/**
 * Why a run that started its browsers together cannot claim the ramped contract.
 * Measured from the recorded starts, so it holds in the aggregate job whatever its
 * environment says. Undefined when the starts match the scenario's ramp or are unknown.
 */
export function simultaneousStartReason(
  rampUpMs: number,
  intervals: readonly LoadSessionActivityInterval[] | undefined
): string | undefined {
  const browser = summarizeStartDistribution(intervals)?.browser;
  if (!browser || rampUpMs / 1_000 <= SIMULTANEOUS_START_WINDOW_SECONDS) return undefined;
  const spread = browser.lastOffsetSeconds - browser.firstOffsetSeconds;
  if (spread > SIMULTANEOUS_START_WINDOW_SECONDS) return undefined;
  return `Browsers started within ${round1(spread)} s instead of the scenario's ${round1(rampUpMs / 1_000)} s ramp: this is the simultaneous-start scenario, not comparable with the ramped G9 contract.`;
}

function line(label: string, value: StartGroupDistribution | undefined): string {
  if (!value) return `- ${label}: none`;
  const spread = round1(value.lastOffsetSeconds - value.firstOffsetSeconds);
  return `- ${label}: ${value.count} started +${value.firstOffsetSeconds} s to +${value.lastOffsetSeconds} s (spread ${spread} s, median +${value.p50OffsetSeconds} s, p95 +${value.p95OffsetSeconds} s, mean gap ${value.meanGapSeconds} s)`;
}

/** Markdown for the evidence report. Always present, even when nothing was recorded. */
export function renderStartDistribution(
  intervals: readonly LoadSessionActivityInterval[] | undefined,
  prepared: { configured: number; prepared: number } | undefined
): string {
  const distribution = summarizeStartDistribution(intervals);
  if (!distribution) return '- Session start distribution: missing (no workflow start recorded)';
  const browser = distribution.browser;
  const spread = browser ? browser.lastOffsetSeconds - browser.firstOffsetSeconds : undefined;
  const shape =
    spread === undefined
      ? distribution.unattributed
        ? 'unknown (this artifact predates per-kind start records)'
        : 'no browser sessions'
      : spread <= SIMULTANEOUS_START_WINDOW_SECONDS
        ? `simultaneous (browsers started within ${round1(spread)} s)`
        : `ramped (browsers started over ${round1(spread)} s, not simultaneously)`;
  const state = prepared
    ? `${prepared.prepared} of ${prepared.configured} sessions were prepared and had their data downloaded before the first start, so every start is warm; a cold start from an empty device is not measured here`
    : 'preparation counts missing';
  return [
    `- Start shape: ${shape}`,
    line('Real browsers', browser),
    line('Virtual readers (API only, start at the barrier)', distribution.virtual),
    ...(distribution.unattributed
      ? [line('Sessions without a recorded kind', distribution.unattributed)]
      : []),
    `- Device state at start: ${state}`,
  ].join('\n');
}
