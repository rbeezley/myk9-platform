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
 */
export type DirectoryAccessChange = 'opened' | 'none';

const STORAGE_PREFIX = 'myk9-directory-access:';

export function planDirectoryAccessChange(
  previous: boolean | null,
  current: boolean,
  replicaPredatesSession: boolean
): DirectoryAccessChange {
  if (!current || previous === true) return 'none';
  return previous === false || replicaPredatesSession ? 'opened' : 'none';
}

/** True when the last full dog sync ran before this app session (none at all: false). */
export function replicaPredatesSession(
  lastFullSyncAt: number | undefined,
  sessionStartedAt: number
): boolean {
  return !!lastFullSyncAt && lastFullSyncAt > 0 && lastFullSyncAt < sessionStartedAt;
}

export function readLastDirectoryAccess(userId: string): boolean | null {
  try {
    const value = window.localStorage.getItem(STORAGE_PREFIX + userId);
    if (value === 'open') return true;
    if (value === 'closed') return false;
  } catch {
    // Storage unavailable: treat as never seen.
  }
  return null;
}

export function writeLastDirectoryAccess(userId: string, canRead: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + userId, canRead ? 'open' : 'closed');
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
  change: DirectoryAccessChange,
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
