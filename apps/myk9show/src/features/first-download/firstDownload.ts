/**
 * MYK9-3354: a device's very first download. It runs in three small batches behind one
 * "Getting your show ready" screen, with a random start delay, so many new devices do not pull
 * everything at the same instant. A device that already holds data is never paced or covered.
 */
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedClubsTable } from '@/services/replication/ReplicatedClubsTable';

/** Tables not listed here download with the last batch. */
export const FIRST_DOWNLOAD_BATCHES = [
  { label: 'Classes and schedule', tables: ['shows', 'clubs', 'trials', 'classes'] },
  { label: 'Dogs and registrations', tables: ['entries', 'dogs', 'dog_registrations'] },
  {
    label: 'Armbands and assignments',
    tables: ['armbands', 'people', 'judge_assignments', 'waitlist_entries', 'paperwork_prints'],
  },
] as const;

export const START_JITTER_MS = 6_000;
export const BATCH_GAP_MS = 2_000;

const SAVED_KEY = 'myk9:has-saved-data';
/** Set by the browser tests, which start every run on an empty device. */
export const FIRST_DOWNLOAD_OFF_KEY = 'myk9:first-download-off';

let check: Promise<boolean> | null = null;
let expedited = false;
const waiters = new Set<() => void>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Synchronous, so a device that already holds data renders its page with no wait at all. */
export function hasSavedData(): boolean {
  return read(SAVED_KEY) !== null || read(FIRST_DOWNLOAD_OFF_KEY) !== null;
}

export function markSavedData(): void {
  try {
    window.localStorage.setItem(SAVED_KEY, '1');
  } catch {
    // Without storage the saved rows themselves still answer isFirstDownload.
  }
}

export function clearSavedData(): void {
  try {
    window.localStorage.removeItem(SAVED_KEY);
  } catch {
    // Nothing to clear.
  }
}

async function neverDownloaded(): Promise<boolean> {
  if (read(FIRST_DOWNLOAD_OFF_KEY) !== null) return false;
  try {
    const synced = await Promise.all(
      [
        replicatedShowsTable,
        replicatedTrialsTable,
        replicatedClassesTable,
        replicatedClubsTable,
      ].map(async table => {
        const metadata = await table.getSyncMetadataOrThrow('');
        return !!(metadata?.lastFullSyncAt || metadata?.lastIncrementalSyncAt);
      })
    );
    return !synced.some(Boolean);
  } catch {
    // A replica that cannot be read may hold the show: never cover or slow it.
    return false;
  }
}

/**
 * Has this device never saved anything? Answered once and shared, so the answer is taken before
 * the first download writes a row, whoever asks first.
 */
export function isFirstDownload(): Promise<boolean> {
  check ??= neverDownloaded();
  return check;
}

/** The first pass has run; later passes are ordinary. */
export function finishFirstDownload(): void {
  check = Promise.resolve(false);
}

export function resetFirstDownload(): void {
  check = null;
  expedited = false;
}

/** The person is waiting (Open now, Try again): start whatever is still held back. */
export function expediteFirstDownload(): void {
  expedited = true;
  for (const wake of [...waiters]) wake();
}

/** Resolves after `ms` (never, when omitted), or at once when expedited or aborted. */
function pause(signal: AbortSignal, ms?: number): Promise<void> {
  if (expedited || signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      waiters.delete(done);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = ms === undefined ? undefined : setTimeout(done, ms);
    waiters.add(done);
    signal.addEventListener('abort', done);
  });
}

/** This device's random share of the start spread. */
export function waitBeforeFirstDownload(signal: AbortSignal): Promise<void> {
  return pause(signal, Math.random() * START_JITTER_MS);
}

/**
 * Run the items batch by batch: a batch starts a short gap after the one before it finished.
 * Results come back in item order. Once expedited, nothing waits for anything.
 */
export async function runInBatches<T extends { name: string }, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
  signal: AbortSignal,
  onSettled?: (result: R) => void
): Promise<R[]> {
  const batchOf = (name: string) => {
    const index = FIRST_DOWNLOAD_BATCHES.findIndex(batch =>
      (batch.tables as readonly string[]).includes(name)
    );
    return index === -1 ? FIRST_DOWNLOAD_BATCHES.length - 1 : index;
  };
  const results: Array<Promise<R>> = [];
  let previous: Promise<unknown> | null = null;
  for (let batch = 0; batch < FIRST_DOWNLOAD_BATCHES.length; batch += 1) {
    if (previous) {
      await Promise.race([previous.then(() => pause(signal, BATCH_GAP_MS)), pause(signal)]);
    }
    const started: Array<Promise<R>> = [];
    items.forEach((item, i) => {
      if (batchOf(item.name) !== batch) return;
      // Each outcome is reported as it lands, so a later batch's wait never hides a failure.
      const result = run(item).then(settled => {
        onSettled?.(settled);
        return settled;
      });
      results[i] = result;
      started.push(result);
    });
    previous = Promise.all(started);
  }
  return Promise.all(results);
}
