import { logger } from '@/services/LoggingService';

/**
 * MYK9-3411: the shared people/dog directory opens for a club's staff only once the
 * club is approved. Approval changes no dog's or person's timestamps, and the dog
 * replica syncs incrementally, so dogs that existed before this device first saw the
 * directory open would never arrive. When this device saw the directory closed for
 * an account and now sees it open, force a full dog and registration sync and reload
 * the people directory.
 *
 * With no answer recorded (a new device, or an account first seen here) the club's
 * approval made nothing on this device stale, and the sync engine's own checks (an
 * empty replica, a scope another account stamped, the periodic full sync) cover what
 * the device held before. Forcing a full sync there pulled the whole roster twice on
 * every fresh staff session and slowed the first load.
 *
 * Losing access (approval revoked) is not handled here: the server stops sending the
 * directory at once, and clearing what a device already saved is the same work as for
 * a removed staff role, tracked in MYK9-3414.
 *
 * The answer is recorded per account only after the refresh succeeded, so a failed
 * refresh is tried again next time.
 */
export type DirectoryAccessChange = 'opened' | 'none';

const STORAGE_PREFIX = 'myk9-directory-access:';

export function planDirectoryAccessChange(
  previous: boolean | null,
  current: boolean
): DirectoryAccessChange {
  return current && previous === false ? 'opened' : 'none';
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
