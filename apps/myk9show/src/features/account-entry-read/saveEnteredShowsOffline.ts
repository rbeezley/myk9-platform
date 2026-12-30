/**
 * Keep an exhibitor's entered shows on the device (MYK9-601).
 *
 * My Shows reads the authoritative view online, and offline falls back to the
 * replication snapshot. That snapshot only holds a show once something synced
 * it (the show-day screens, the offline-ready badge), so an exhibitor who only
 * ever opened My Shows had nothing to fall back to: a cold offline boot showed
 * "still confirming your account" with every entry hidden. After a CONFIRMED
 * read, this saves each show that still matters through the same at-show sync
 * the show-day screens use, so the offline read has rows to show.
 *
 * Best effort: a failed save changes nothing the page shows, and is tried again a few times.
 *
 * @module features/account-entry-read/saveEnteredShowsOffline
 */

import { syncAtShowData } from '@/features/at-show/atShowDataAdapter';
import { gatherShowStructureScopes } from '@/features/offline-readiness/showStructureScopes';
import { replicatedArmbandsTable, replicatedShowsTable } from '@/services/replication';
import { logger } from '@/services/LoggingService';
import { getSyncAccountId } from '@/services/replication/attendedShowsFilter';
import { isKeptOffDevice } from '@/features/saved-shows/removedShows';
import { takeArmbandCatchUp } from '@/services/database/entries/armbandCatchUp';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';

/**
 * How long a show saved here counts as saved (MYK9-3275). My Entries saves on every confirmed read,
 * so every reload re-saved every show seconds after the last save: about 15 requests a show. A
 * show saved this recently is skipped only while the server's rows for it are the ones saved
 * (same entry ids and edit stamps): a new, changed or removed entry saves the show again at once.
 * The mark lives in storage but the entries in IndexedDB, so the skip also asks the replica
 * (`hasShowEntriesSynced`): a cleared cache or a replica reset saves the show again at once.
 */
export const SAVED_SHOW_FRESH_MS = 10 * 60 * 1000;
const SAVED_KEY = 'myk9:enteredShowsSaved:';

/** When each show was last saved, and the fingerprint of the server rows it was saved for. */
type SavedAt = Record<string, { at: number; rows: string }>;
/** Kept in memory too, so a browser that blocks or fills its storage still skips within the session. */
const savedInMemory = new Map<string, SavedAt>();

function readSaved(accountId: string): SavedAt {
  const kept = savedInMemory.get(accountId) ?? {};
  try {
    const raw = globalThis.localStorage?.getItem(SAVED_KEY + accountId);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...(parsed as SavedAt), ...kept };
    }
  } catch {
    // Unreadable storage: the in-memory record still answers.
  }
  return kept;
}

/**
 * The confirmed read's rows for each show, as one string: entry id, edit stamp, status and class,
 * sorted. Any entry added, removed or edited on the server gives the show a new fingerprint.
 */
export function showRowFingerprints(
  rows: ReadonlyArray<Record<string, unknown>>
): Map<string, string> {
  const byShow = new Map<string, string[]>();
  for (const row of rows) {
    if (typeof row.show_id !== 'string' || !row.show_id) continue;
    const parts = [row.id, row.updated_at, row.entry_status, row.class_id, row.deleted_at];
    const list = byShow.get(row.show_id) ?? [];
    list.push(parts.map(part => String(part ?? '')).join('|'));
    byShow.set(row.show_id, list);
  }
  return new Map([...byShow].map(([showId, list]) => [showId, list.sort().join(';')]));
}

function isFresh(mark: SavedAt[string] | undefined, at: number): mark is SavedAt[string] {
  return (
    typeof mark?.at === 'number' &&
    typeof mark.rows === 'string' &&
    mark.at <= at &&
    at - mark.at < SAVED_SHOW_FRESH_MS
  );
}

function noteSaved(accountId: string, showId: string, rows: string, at: number): void {
  // Drop stale marks so the record never grows past the shows that still count.
  const saved: SavedAt = {};
  for (const [id, mark] of Object.entries(readSaved(accountId))) {
    if (isFresh(mark, at)) saved[id] = mark;
  }
  saved[showId] = { at, rows };
  savedInMemory.set(accountId, saved);
  try {
    globalThis.localStorage?.setItem(SAVED_KEY + accountId, JSON.stringify(saved));
  } catch {
    // Storage full or blocked: the in-memory record still skips within this session.
  }
}

/**
 * The shows whose row the device can hold: the view's `show` embed is null for a show this account
 * cannot read (a draft), and a soft-deleted show (which a site admin can still read) never enters
 * the shows replica. Asking for either would fail on every read and re-save the show each time.
 */
export function readableShowIds(rows: ReadonlyArray<Record<string, unknown>>): Set<string> {
  const ids = new Set<string>();
  for (const row of rows) {
    const show = row.show as { deleted_at?: unknown } | null | undefined;
    if (typeof row.show_id === 'string' && show && typeof show === 'object' && !show.deleted_at) {
      ids.add(row.show_id);
    }
  }
  return ids;
}

/**
 * Everything the offline My Entries read joins for this show is on the device: its entries, its
 * trials and every trial's classes, and (for a show the account can read) the show row itself.
 * The entries alone were not enough (MYK9-3206): a cold offline reload then listed the entries
 * under "Show not published yet" and "Class not published yet". A failed device read answers no.
 */
async function isShowWholeOnDevice(showId: string, needsShowRow: boolean): Promise<boolean> {
  try {
    if (!(await hasShowEntriesSynced(showId))) return false;
    const structure = await gatherShowStructureScopes(showId);
    return (
      (structure.show.hydrated || !needsShowRow) &&
      structure.trials.hydrated &&
      structure.classes.hydrated
    );
  } catch {
    return false;
  }
}

/**
 * The picked shows to save now: every one not saved by this account within `SAVED_SHOW_FRESH_MS`,
 * every one whose server rows changed since, and every one the device no longer holds whole
 * (cleared cache, replica reset, a show row or class that never arrived).
 */
async function showsToSaveNow(
  accountId: string | null,
  showIds: string[],
  fingerprints: ReadonlyMap<string, string>,
  readable: ReadonlySet<string>,
  at: number
): Promise<string[]> {
  if (!accountId) return showIds;
  const saved = readSaved(accountId);
  const due: string[] = [];
  for (const id of showIds) {
    const mark = saved[id];
    const same = isFresh(mark, at) && mark.rows === fingerprints.get(id);
    if (!same || !(await isShowWholeOnDevice(id, readable.has(id)))) due.push(id);
  }
  return due;
}

/**
 * The at-show sync saves a show's trials, classes and entries but not the show row: that comes
 * from the background pass, which may not have run or kept it. Pull it by id when the device lacks
 * it, so the offline read can name the show (MYK9-3206). One request, and only when it is missing.
 * Resolves whether the row is on the device afterwards.
 */
async function ensureShowRow(showId: string): Promise<boolean> {
  if (await replicatedShowsTable.getShowById(showId)) return true;
  return (await replicatedShowsTable.pullShowById(showId)) !== null;
}

/**
 * The waits before trying again the shows that did not arrive (MYK9-3636). A save starts while the
 * app's startup sync still has the device busy, and there a show's own sync can fail; without a
 * retry, an exhibitor who opened My Shows once and then lost signal was missing that show.
 */
export const RETRY_DELAYS_MS: readonly number[] = [15_000, 60_000, 180_000];
/** Each wait grows by up to this share, so devices that failed together do not return together. */
const RETRY_JITTER = 0.25;

/** The newest save; an older one schedules no retry, because this one covers its shows. */
let latestSave = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

function supersedeSaves(): number {
  clearTimeout(retryTimer);
  return ++latestSave;
}

/** Sync one show for offline use and mark it saved. False when it did not fully arrive. */
async function saveShow(
  showId: string,
  accountId: string | null,
  rows: string,
  needsShowRow: boolean
): Promise<boolean> {
  try {
    const outcome = await syncAtShowData(showId, { skipArmbands: true });
    // A failed or short save spends no request on the show row.
    if (outcome?.success !== true) return false;
    if (needsShowRow && !(await ensureShowRow(showId))) return false;
    if (accountId && getSyncAccountId() === accountId) {
      noteSaved(accountId, showId, rows, Date.now());
    }
    return true;
  } catch (error) {
    logger.warn('Could not save an entered show for offline use', 'database', {
      showId,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/** What one confirmed read's save and its retries share. */
interface SaveBatch {
  save: number;
  accountId: string | null;
  fingerprints: ReadonlyMap<string, string>;
  readable: ReadonlySet<string>;
}

/**
 * Save the shows one at a time, then schedule another try at the ones that did not arrive, for as
 * long as this is still the newest save and the same account is signed in.
 */
async function saveShows(showIds: readonly string[], batch: SaveBatch, attempt = 0): Promise<void> {
  const { save, accountId, fingerprints, readable } = batch;
  const failed: string[] = [];
  for (const showId of showIds) {
    const rows = fingerprints.get(showId) ?? '';
    if (!(await saveShow(showId, accountId, rows, readable.has(showId)))) failed.push(showId);
  }
  const delay = RETRY_DELAYS_MS[attempt];
  if (failed.length === 0 || delay === undefined || !accountId || save !== latestSave) return;
  retryTimer = setTimeout(
    () => {
      if (getSyncAccountId() === accountId) void saveShows(failed, batch, attempt + 1);
    },
    delay * (1 + Math.random() * RETRY_JITTER)
  );
}

/** Forget every saved-show mark and pending retry (tests). */
export function resetSavedShowsForTests(): void {
  supersedeSaves();
  savedInMemory.clear();
}

/** A cap, so an account with many shows cannot start an unbounded sync burst. */
export const MAX_SHOWS_SAVED_OFFLINE = 6;

/**
 * The shows worth saving: entered, and not over, nearest first so the cap drops
 * the farthest-off shows rather than the next event. A show with no end date is
 * kept and ranked as running now, because dropping it would hide entries.
 *
 * A show the account cannot read (such as a draft or deleted one: null or deleted
 * `show` embed) is ranked after every readable show, so it only takes a spare slot. It
 * has no end date to rank by, and counting it as running now let such shows fill
 * all the slots, leaving the published ones unsaved (MYK9-3357). Among those, a
 * show with a live entry comes before one whose entry rows are all soft-deleted.
 *
 * `cutoff` is a `YYYY-MM-DD` day: shows that ended before it are skipped. The
 * caller passes yesterday's UTC date so a show still running on its last local
 * day is kept in every US time zone (UTC midnight comes first); keeping one
 * ended show a day too long costs one sync.
 */
export function pickShowsToSaveOffline(
  rows: ReadonlyArray<Record<string, unknown>>,
  cutoff: string
): string[] {
  const readable = readableShowIds(rows);
  const endByShow = new Map<string, string>();
  const live = new Set<string>();
  for (const row of rows) {
    const showId = row.show_id;
    if (typeof showId !== 'string' || !showId) continue;
    const show = row.show as { end_date?: string | null } | null | undefined;
    const endDate = typeof show?.end_date === 'string' ? show.end_date : cutoff;
    if (endDate < cutoff) continue;
    endByShow.set(showId, endDate);
    if (!row.deleted_at) live.add(showId);
  }
  const rank = (showId: string) => (readable.has(showId) ? 0 : live.has(showId) ? 1 : 2);
  return [...endByShow.entries()]
    .sort(([idA, a], [idB, b]) => rank(idA) - rank(idB) || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, MAX_SHOWS_SAVED_OFFLINE)
    .map(([showId]) => showId);
}

/** Save the entered, not-yet-over shows for offline use. Never throws. */
export function saveEnteredShowsOffline(
  rows: ReadonlyArray<Record<string, unknown>>,
  now: Date = new Date()
): void {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const accountId = getSyncAccountId();
  const picked = pickShowsToSaveOffline(rows, cutoff);
  // MYK9-3216: a read that named new shows already started an armband sync; take it now, before the
  // shows save, so the batch reuses it instead of running a second refresh behind it. Taken even
  // when nothing qualifies, so an unused handle never lingers for a later save.
  const catchUp = takeArmbandCatchUp(accountId, picked);
  const save = supersedeSaves();
  if (picked.length === 0) return;
  // One show at a time, and the account-wide armbands once for the whole batch (MYK9-3206): each
  // show's own sync leaves them out, so six shows cost one armband refresh, not six. Every show is
  // remembered as attended before it runs, so the one refresh covers all of them.
  void (async () => {
    const fingerprints = showRowFingerprints(rows);
    const readable = readableShowIds(rows);
    const wanted: string[] = [];
    for (const id of picked) if (!(await isKeptOffDevice(id))) wanted.push(id);
    const showIds = await showsToSaveNow(accountId, wanted, fingerprints, readable, Date.now());
    if (showIds.length === 0) return;
    await saveShows(showIds, { save, accountId, fingerprints, readable });
    try {
      // The catch-up read the attended set after every show was remembered, so a successful one
      // already covers this batch; a failed one is retried here.
      if (catchUp && (await catchUp)) return;
      await replicatedArmbandsTable.sync();
    } catch (error) {
      logger.warn('Could not save the armbands for offline use', 'database', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })();
}
