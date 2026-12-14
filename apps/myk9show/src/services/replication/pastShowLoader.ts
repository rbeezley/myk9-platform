/**
 * Load a completed show on open (MYK9-2913).
 *
 * With `features.replicationSkipPastShows` on, a first sync leaves completed shows' trials and
 * classes out. Opening one runs a scoped pass per table, online, and caches the result.
 * Whether a show is on the device is read from the sync metadata (`gatherShowStructureScopes`),
 * so an evicted row is noticed and repaired, and an empty trial is not mistaken for a gap.
 *
 * - `ready`: nothing to load (flag off, show not completed) or the show's data is on the device.
 * - `loaded`: this call just downloaded it; queries over those tables should refresh.
 * - `not-downloaded`: offline and the show is not whole on the device.
 * - `failed`: online but a pass failed; whatever was cached is left alone and the next open retries.
 * - `pending`: the show row is not on the device yet (cold start); ask again shortly.
 * - `downloading`: the network pass is running, reported to every page that asks for the show.
 */
import { logger } from '@myk9/core';
import { features } from '@/config/features';
import { gatherShowStructureScopes } from '@/features/offline-readiness/showStructureScopes';
import { replicatedShowsTable } from './ReplicatedShowsTable';
import { replicatedTrialsTable } from './ReplicatedTrialsTable';
import { replicatedClassesTable } from './ReplicatedClassesTable';
import { replicatedArmbandsTable } from './ReplicatedArmbandsTable';
import { replicatedJudgeAssignmentsTable } from './ReplicatedJudgeAssignmentsTable';
import {
  getOpenedShowIds,
  isExhibitorOnlyAccount,
  rememberOpenedShow,
} from './attendedShowsFilter';

export type PastShowLoadState =
  'ready' | 'loaded' | 'not-downloaded' | 'failed' | 'pending' | 'downloading';

interface Running {
  promise: Promise<PastShowLoadState>;
  downloading: boolean;
  listeners: Set<() => void>;
}

const inFlight = new Map<string, Running>();

/**
 * A download unsettled by now is stalled (Wi-Fi that reports online but carries nothing): it
 * ends as `failed`, so whatever is cached shows and a retry starts a fresh run.
 */
export const PAST_SHOW_LOAD_DEADLINE_MS = 45_000;

/** The notice's Try again button asks every open page's loader to run again. */
export const PAST_SHOW_RETRY_EVENT = 'myk9:past-show-retry';

export function requestPastShowRetry(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PAST_SHOW_RETRY_EVENT));
}

export function resetPastShowLoaderForTests(): void {
  inFlight.clear();
}

async function isWholeShow(showId: string): Promise<boolean> {
  const structure = await gatherShowStructureScopes(showId);
  return structure.trials.hydrated && structure.classes.hydrated;
}

/**
 * MYK9-3018: an exhibitor-only device keeps armbands and judge assignments for the shows it
 * attends. Opening any other show online loads them for that show and remembers it, so the show
 * stays available offline afterwards. Offline it loads nothing and the page shows what it has.
 */
async function loadAttendedShowData(showId: string, online: boolean): Promise<PastShowLoadState> {
  if (!isExhibitorOnlyAccount() || getOpenedShowIds().has(showId) || !online) return 'ready';
  // Background only: the page already has the show, so it never waits behind a spinner or a
  // "not downloaded" notice. A failure is retried on the next open.
  try {
    const results = await Promise.all([
      replicatedArmbandsTable.sync(showId),
      replicatedJudgeAssignmentsTable.sync(showId),
    ]);
    const failed = results.find(result => !result.success);
    if (failed) throw new Error(failed.error ?? 'the show armbands or judges did not load');
    rememberOpenedShow(showId);
    return 'loaded';
  } catch (error) {
    logger.warn('[attended-shows] Loading an opened show failed', 'replication', {
      showId,
      message: error instanceof Error ? error.message : String(error),
    });
    return 'ready';
  }
}

async function load(
  showId: string,
  online: boolean,
  startDownloading: () => void
): Promise<PastShowLoadState> {
  try {
    const show = await replicatedShowsTable.get(showId);
    if (!show) return 'pending';
    if (show.status !== 'completed') return loadAttendedShowData(showId, online);
    const past = await loadCompletedShow(showId, online, startDownloading);
    if (past !== 'ready' && past !== 'loaded') return past;
    const attended = await loadAttendedShowData(showId, online);
    return past === 'loaded' || attended === 'loaded' ? 'loaded' : 'ready';
  } catch (error) {
    logger.warn('[past-shows] Loading a show failed', 'replication', {
      showId,
      message: error instanceof Error ? error.message : String(error),
    });
    return 'failed';
  }
}

async function loadCompletedShow(
  showId: string,
  online: boolean,
  startDownloading: () => void
): Promise<PastShowLoadState> {
  if (!features.replicationSkipPastShows) return 'ready';
  try {
    const whole = await isWholeShow(showId);
    if (whole) return 'ready';
    if (!online) return 'not-downloaded';
    startDownloading();

    const trialsResult = await replicatedTrialsTable.sync(showId);
    if (!trialsResult.success) {
      throw new Error(trialsResult.error ?? 'the show trials did not load');
    }
    const trials = await replicatedTrialsTable.getTrialsByShow(showId);
    const results = await Promise.all(trials.map(trial => replicatedClassesTable.sync(trial.id)));
    const failed = results.find(result => !result.success);
    if (failed) throw new Error(failed.error ?? 'a show pass failed');
    return 'loaded';
  } catch (error) {
    logger.warn('[past-shows] Loading a completed show failed', 'replication', {
      showId,
      message: error instanceof Error ? error.message : String(error),
    });
    return 'failed';
  }
}

/**
 * Loads a completed show's data if it is not on the device yet. Never throws. `onDownloading`
 * fires when the network pass starts, also for a page that joins a pass already running.
 */
export function ensureShowLoaded(
  showId: string,
  online: boolean = typeof navigator === 'undefined' || navigator.onLine,
  onDownloading?: () => void
): Promise<PastShowLoadState> {
  if (!features.replicationSkipPastShows && !features.replicationAttendedShowsOnly) {
    return Promise.resolve('ready');
  }
  const key = `${showId}:${online}`;
  const existing = inFlight.get(key);
  if (existing) {
    if (onDownloading) {
      if (existing.downloading) onDownloading();
      else existing.listeners.add(onDownloading);
    }
    return existing.promise;
  }
  const running: Running = {
    promise: Promise.resolve('ready'),
    downloading: false,
    listeners: new Set(onDownloading ? [onDownloading] : []),
  };
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<PastShowLoadState>(resolve => {
    deadlineTimer = setTimeout(() => {
      logger.warn('[past-shows] Loading a completed show timed out', 'replication', { showId });
      // Out of the map at once, so the next ask starts a fresh run instead of joining this one.
      if (inFlight.get(key) === running) inFlight.delete(key);
      resolve('failed');
    }, PAST_SHOW_LOAD_DEADLINE_MS);
  });
  const work = load(showId, online, () => {
    running.downloading = true;
    for (const listener of running.listeners) listener();
    running.listeners.clear();
  });
  running.promise = Promise.race([work, deadline]).finally(() => {
    clearTimeout(deadlineTimer);
    if (inFlight.get(key) === running) inFlight.delete(key);
  });
  inFlight.set(key, running);
  return running.promise;
}
