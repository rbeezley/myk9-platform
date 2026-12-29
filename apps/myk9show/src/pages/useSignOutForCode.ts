/**
 * The MYK9-3677 "sign out so a show code works" path: this device only, the unsent-work warning
 * first, then code entry. Shared by the sign-in dialog and the ringside empty class (MYK9-3717).
 */
import { useState } from 'react';
import type { SignOutWarningContext } from '@/components/layout/signOutGuard';
import { resolveSignOutWarning } from '@/components/layout/signOutWarning';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useGlobalSyncStatus } from '@/hooks/useGlobalSyncStatus';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { notifications } from '@/lib/notifications';
import { clearHandedOffPasscode, stashPasscodeForSignOut } from './passcodeHandoff';

export function useSignOutForCode({
  passcode,
  onStop,
}: {
  /** The code already typed, carried across the reload. Omitted: they type it next. */
  passcode?: string;
  /** The person backed out, or the sign-out failed. */
  onStop?: () => void;
} = {}) {
  const { signOut, getUserRoles } = useAuthContext();
  const [warning, setWarning] = useState<SignOutWarningContext | null>(null);
  const [leaving, setLeaving] = useState(false);
  const globalSync = useGlobalSyncStatus();
  const networkStatus = useNetworkStatus();
  // Read at the tap: the signal can drop while a dialog is open.
  const isOffline = !networkStatus.isOnline || globalSync.status === 'offline';

  const stop = () => {
    setWarning(null);
    setLeaving(false);
    onStop?.();
  };

  const confirm = () => {
    if (passcode) stashPasscodeForSignOut(passcode);
    // Only this device: handing a shared tablet to a code must not sign them out elsewhere.
    signOut('/at-show?passcode=1', { thisDeviceOnly: true })?.catch(() => {
      // Still signed in: drop the code and say so, rather than leave a dead control.
      clearHandedOffPasscode();
      notifications.error('Could not sign out. Check your signal and try again.');
      stop();
    });
  };

  const start = async () => {
    setLeaving(true);
    const next = await resolveSignOutWarning({ isOffline, roles: getUserRoles() });
    if (next) setWarning(next);
    else confirm();
  };

  return { leaving, warning, start, confirm, stop };
}
