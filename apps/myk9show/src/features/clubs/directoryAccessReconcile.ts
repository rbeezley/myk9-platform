import { logger } from '@/services/LoggingService';

/**
 * MYK9-3411: the shared people/dog directory opens for a club's staff only once the
 * club is approved. Approval changes no dog's or person's timestamps, and the dog
 * replica syncs incrementally, so dogs that existed before this device first saw the
 * directory open would never arrive. When this device saw the directory closed for
 * an account and now sees it open, force a full dog and registration sync and reload
 * the people directory.
 *
 * An account that is not staff is recorded as closed (MYK9-3418): its replica holds only
 * what an exhibitor may read, so becoming staff, with the app open or not, is the same
 * closed -> open change and forces the refresh.
 *
 * With no answer recorded (a new device, or the first run of this code), refresh only
 * when the dog replica was last fully synced before this app session started: that
 * replica may hold only what an earlier, more limited access allowed. A replica first
 * filled in this session is already complete, and forcing a second full pull there
 * slowed the first load of every fresh session.
 *
 * The answer is recorded per account only after the refresh succeeded, so a failed
 * refresh is tried again next time.
 *
 * MYK9-3414: the reverse change (open -> closed, a staff role removed or a club's
 * approval revoked) removes what this device saved and may no longer show. The
 * server is asked first, so a role lookup that fell back to exhibitor removes
 * nothing. `unsettled` is recorded before a download or a removal starts, so a
 * half-finished one is finished later: a full refresh if the directory is open by
 * then, a removal if it is closed.
 */
export type DirectoryAccessChange = 'opened' | 'closed' | 'none';

export type DirectoryAccessRecord = boolean | 'unsettled';

const STORAGE_PREFIX = 'myk9-directory-access:';

export function planDirectoryAccessChange(
  previous: DirectoryAccessRecord | null,
  current: boolean,
  replicaPredatesSession: boolean
): DirectoryAccessChange {
  if (!current) return previous === true || previous === 'unsettled' ? 'closed' : 'none';
  if (previous === true) return 'none';
  return previous !== null || replicaPredatesSession ? 'opened' : 'none';
}

/** True when the last full dog sync ran before this app session (none at all: false). */
export function replicaPredatesSession(
  lastFullSyncAt: number | undefined,
  sessionStartedAt: number
): boolean {
  return !!lastFullSyncAt && lastFullSyncAt > 0 && lastFullSyncAt < sessionStartedAt;
}

export function readLastDirectoryAccess(userId: string): DirectoryAccessRecord | null {
  try {
    const value = window.localStorage.getItem(STORAGE_PREFIX + userId);
    if (value === 'open') return true;
    if (value === 'closed') return false;
    if (value === 'unsettled') return 'unsettled';
  } catch {
    // Storage unavailable: treat as never seen.
  }
  return null;
}

export function writeLastDirectoryAccess(userId: string, record: DirectoryAccessRecord): void {
  try {
    const value = record === 'unsettled' ? record : record ? 'open' : 'closed';
    window.localStorage.setItem(STORAGE_PREFIX + userId, value);
  } catch {
    // Storage unavailable: the refresh runs again next time, which is harmless.
  }
}

export interface DirectoryRefreshers {
  fullDogSync: () => Promise<{ success: boolean }>;
  fullRegistrationSync: () => Promise<{ success: boolean }>;
  /** Resolves true only when the people directory loaded completely. */
  reloadPeople: () => Promise<boolean>;
}

/** Runs the refresh for `change`; resolves true when it fully succeeded. */
export async function applyDirectoryAccessChange(
  change: Exclude<DirectoryAccessChange, 'closed'>,
  refreshers: DirectoryRefreshers
): Promise<boolean> {
  if (change === 'none') return true;
  try {
    const dogs = await refreshers.fullDogSync();
    const registrations = await refreshers.fullRegistrationSync();
    const people = await refreshers.reloadPeople();
    return dogs.success && registrations.success && people;
  } catch (error) {
    logger.warn('Directory access refresh failed; will retry', 'app', { change }, error as Error);
    return false;
  }
}

/** Each prune resolves true only when it read the server completely. */
export interface DirectoryPruners {
  /** The server's answer; rejects when it cannot be asked. */
  serverStillAllows: () => Promise<boolean>;
  pruneDogs: () => Promise<boolean>;
  pruneRegistrations: () => Promise<boolean>;
  prunePeople: () => Promise<boolean>;
}

/**
 * MYK9-3414: removes the saved directory rows this account can no longer read
 * (pending local writes are kept by the prunes). Every prune runs even when an
 * earlier one fails; `retry` asks for the whole removal again next time.
 */
export async function applyDirectoryClosed(
  pruners: DirectoryPruners,
  onConfirmed: () => void
): Promise<'done' | 'retry' | 'still-open'> {
  try {
    if (await pruners.serverStillAllows()) return 'still-open';
  } catch (error) {
    logger.warn('Could not confirm directory access; will retry', 'app', {}, error as Error);
    return 'retry';
  }
  onConfirmed();
  let complete = true;
  // Dogs first: registration cleanup drops rows whose dog has left.
  for (const prune of [pruners.pruneDogs, pruners.pruneRegistrations, pruners.prunePeople]) {
    try {
      if (!(await prune())) complete = false;
    } catch (error) {
      logger.warn('Directory removal step failed; will retry', 'app', {}, error as Error);
      complete = false;
    }
  }
  return complete ? 'done' : 'retry';
}
