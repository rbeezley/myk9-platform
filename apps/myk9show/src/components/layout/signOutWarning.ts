/**
 * Decides, at the click, whether signing out needs the warning (MYK9-202, MYK9-2013).
 *
 * The unsent count is read fresh from this device when the person taps Sign out, through the
 * one unsent-work source (MYK9-2011), never from a hook's last value: a menu that has just
 * mounted would otherwise read "nothing unsent" before its first read finished.
 */
import { readDeviceUnsentWork, type UnsentWork } from '@/services/replication/unsentWork';
import {
  getSignOutGuardMode,
  type SignOutUnsent,
  type SignOutWarningContext,
} from './signOutGuard';
import { isDevicePushOn } from '@/services/notifications/releaseDevicePush';

/** This device's unsent work for the guard; null when it could not be read. */
export async function readSignOutUnsent(
  read: () => Promise<UnsentWork> = readDeviceUnsentWork
): Promise<SignOutUnsent | null> {
  try {
    const work = await read();
    // MYK9-2479: payments are named on their own, so they leave the "other changes" count.
    const payments = work.paymentCount ?? 0;
    return {
      scores: work.unsentScoreCount,
      otherChanges: work.otherChangeCount - payments,
      ...(payments > 0 ? { payments } : {}),
    };
  } catch {
    return null;
  }
}

/** The warning to show, or null when signing out needs none. */
export async function resolveSignOutWarning({
  isOffline,
  roles,
  read,
  alerts = isDevicePushOn,
}: {
  isOffline: boolean;
  roles: readonly string[];
  read?: () => Promise<UnsentWork>;
  alerts?: () => Promise<boolean>;
}): Promise<SignOutWarningContext | null> {
  const unsent = await readSignOutUnsent(read);
  const mode = getSignOutGuardMode({ isOffline, roles, unsent });
  if (mode === 'none') return null;
  return { mode, unsent, ...((await alerts()) ? { alertsOn: true } : {}) };
}
