import { logger } from '@/services/LoggingService';

/**
 * MYK9-3411: the shared people/dog directory opens for a club's staff only once the
 * club is approved, and closes again if approval is revoked. Neither change touches
 * a dog's or person's timestamps, so this device's saved copies must be brought in
 * line when the server's answer changes:
 *
 * - opened: the dog replica syncs incrementally, so dogs that existed before approval
 *   would never arrive. Force a full dog (and registration) sync and reload the people
 *   directory.
 * - closed (or first seen closed on this device): drop saved dogs the server no longer
 *   shows (pending local writes are kept) and reload the people directory, which
 *   replaces it with what the server still allows.
 *
 * The last answer is kept per account on the device, and only after the refresh
 * succeeded, so a failed refresh is tried again next time.
 */
export type DirectoryAccessChange = 'opened' | 'closed' | 'none';

const STORAGE_PREFIX = 'myk9-directory-access:';

export function planDirectoryAccessChange(
  previous: boolean | null,
  current: boolean
): DirectoryAccessChange {
  if (current) return previous === false ? 'opened' : 'none';
  return previous === false ? 'none' : 'closed';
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
  pruneDogs: () => Promise<unknown>;
  reloadPeople: () => Promise<void>;
}

/** Runs the refresh for `change`; resolves true when it fully succeeded. */
export async function applyDirectoryAccessChange(
  change: DirectoryAccessChange,
  refreshers: DirectoryRefreshers
): Promise<boolean> {
  if (change === 'none') return true;
  try {
    if (change === 'opened') {
      const dogs = await refreshers.fullDogSync();
      const registrations = await refreshers.fullRegistrationSync();
      await refreshers.reloadPeople();
      return dogs.success && registrations.success;
    }
    await refreshers.pruneDogs();
    await refreshers.reloadPeople();
    return true;
  } catch (error) {
    logger.warn('Directory access refresh failed; will retry', 'app', { change }, error as Error);
    return false;
  }
}
