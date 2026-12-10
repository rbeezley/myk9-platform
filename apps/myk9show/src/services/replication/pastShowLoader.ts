/**
 * Load a completed show on open (MYK9-2913).
 *
 * With `features.replicationSkipPastShows` on, a first sync leaves completed shows' trials,
 * classes, judge assignments and armbands out. Opening one runs a scoped pass per table, online,
 * and caches the result; a show opened and cached once is marked loaded and stays on the device.
 *
 * - `ready`: nothing to load (flag off, show not completed) or the show's data is on the device.
 * - `loaded`: this call just downloaded it; queries over those tables should refresh.
 * - `not-downloaded`: offline and the show was never loaded (nothing cached to show).
 * - `failed`: online but a pass failed; whatever was cached is left alone and the next open retries.
 */
import { logger } from '@myk9/core';
import { features } from '@/config/features';
import { replicatedShowsTable } from './ReplicatedShowsTable';
import { replicatedTrialsTable } from './ReplicatedTrialsTable';
import { replicatedClassesTable } from './ReplicatedClassesTable';
import { replicatedJudgeAssignmentsTable } from './ReplicatedJudgeAssignmentsTable';
import { replicatedArmbandsTable } from './ReplicatedArmbandsTable';

export type PastShowLoadState = 'ready' | 'loaded' | 'not-downloaded' | 'failed';

const LOADED_KEY = 'myk9:pastShowsLoaded';
const inFlight = new Map<string, Promise<PastShowLoadState>>();

function readLoaded(): Set<string> {
  try {
    const raw = globalThis.localStorage?.getItem(LOADED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

function markLoaded(showId: string): void {
  try {
    const loaded = readLoaded().add(showId);
    globalThis.localStorage?.setItem(LOADED_KEY, JSON.stringify([...loaded]));
  } catch {
    // Storage blocked: the show reloads on its next open.
  }
}

export function resetPastShowLoaderForTests(): void {
  inFlight.clear();
}

async function load(showId: string, online: boolean): Promise<PastShowLoadState> {
  const show = await replicatedShowsTable.get(showId);
  if (show?.status !== 'completed') return 'ready';
  if (readLoaded().has(showId)) return 'ready';

  if (!online) {
    const cached = await replicatedTrialsTable.getTrialsByShow(showId);
    return cached.length > 0 ? 'ready' : 'not-downloaded';
  }

  try {
    const trialsResult = await replicatedTrialsTable.sync(showId);
    if (!trialsResult.success) throw new Error(trialsResult.error ?? 'trials sync failed');
    const trials = await replicatedTrialsTable.getTrialsByShow(showId);
    const results = await Promise.all([
      ...trials.map(trial => replicatedClassesTable.sync(trial.id)),
      replicatedJudgeAssignmentsTable.sync(showId),
      replicatedArmbandsTable.sync(showId),
    ]);
    const failed = results.find(result => !result.success);
    if (failed) throw new Error(failed.error ?? 'a show pass failed');
    markLoaded(showId);
    return 'loaded';
  } catch (error) {
    logger.warn('[past-shows] Loading a completed show failed', 'replication', {
      showId,
      message: error instanceof Error ? error.message : String(error),
    });
    return 'failed';
  }
}

/** Loads a completed show's data if it is not on the device yet. Never throws. */
export function ensureShowLoaded(
  showId: string,
  online: boolean = typeof navigator === 'undefined' || navigator.onLine
): Promise<PastShowLoadState> {
  if (!features.replicationSkipPastShows) return Promise.resolve('ready');
  const key = `${showId}:${online}`;
  const running = inFlight.get(key);
  if (running) return running;
  const promise = load(showId, online).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}
