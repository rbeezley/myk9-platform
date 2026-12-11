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

export type PastShowLoadState =
  'ready' | 'loaded' | 'not-downloaded' | 'failed' | 'pending' | 'downloading';

interface Running {
  promise: Promise<PastShowLoadState>;
  downloading: boolean;
  listeners: Set<() => void>;
}

const inFlight = new Map<string, Running>();

export function resetPastShowLoaderForTests(): void {
  inFlight.clear();
}

async function isWholeShow(showId: string): Promise<boolean> {
  const structure = await gatherShowStructureScopes(showId);
  return structure.trials.hydrated && structure.classes.hydrated;
}

async function load(
  showId: string,
  online: boolean,
  startDownloading: () => void
): Promise<PastShowLoadState> {
  try {
    const show = await replicatedShowsTable.get(showId);
    if (!show) return 'pending';
    if (show.status !== 'completed') return 'ready';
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
  if (!features.replicationSkipPastShows) return Promise.resolve('ready');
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
  running.promise = load(showId, online, () => {
    running.downloading = true;
    for (const listener of running.listeners) listener();
    running.listeners.clear();
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, running);
  return running.promise;
}
