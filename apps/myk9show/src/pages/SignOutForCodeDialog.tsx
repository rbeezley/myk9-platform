/**
 * SignOutForCodeDialog — MYK9-3677. A signed-in account with no staff access to the show typed a
 * judge, steward or admin code. Say so plainly, and do the sign-out for them.
 */
import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { SignOutWarningDialog } from '@/components/layout/SignOutWarningDialog';
import type { SignOutWarningContext } from '@/components/layout/signOutGuard';
import { resolveSignOutWarning } from '@/components/layout/signOutWarning';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useGlobalSyncStatus } from '@/hooks/useGlobalSyncStatus';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { notifications } from '@/lib/notifications';
import type { UserRole as RingsideRole } from '@myk9/ringside';
import { clearHandedOffPasscode, stashPasscodeForSignOut } from './passcodeHandoff';
import { humanizeRingsideRole } from './SmartSignInPage.helpers';

export interface SignOutForCodeDialogProps {
  userName: string;
  showName: string;
  role: RingsideRole;
  passcode: string;
  onCancel: () => void;
}

export function SignOutForCodeDialog({
  userName,
  showName,
  role,
  passcode,
  onCancel,
}: SignOutForCodeDialogProps) {
  const { signOut, getUserRoles } = useAuthContext();
  const [warning, setWarning] = useState<SignOutWarningContext | null>(null);
  const [leaving, setLeaving] = useState(false);
  const globalSync = useGlobalSyncStatus();
  const networkStatus = useNetworkStatus();
  // Read at the tap: the signal can drop while this dialog is open.
  const isOffline = !networkStatus.isOnline || globalSync.status === 'offline';

  const signOutWithCode = () => {
    stashPasscodeForSignOut(passcode);
    // Only this device: handing a shared tablet to a code must not sign them out elsewhere.
    signOut('/at-show?passcode=1', { thisDeviceOnly: true })?.catch(() => {
      // Still signed in: drop the code and say so, rather than leave a dead dialog.
      clearHandedOffPasscode();
      notifications.error('Could not sign out. Check your signal and try again.');
      onCancel();
    });
  };

  const handleContinue = async () => {
    setLeaving(true);
    const next = await resolveSignOutWarning({ isOffline, roles: getUserRoles() });
    if (next) setWarning(next);
    else signOutWithCode();
  };

  if (warning) {
    return (
      <SignOutWarningDialog context={warning} onCancel={onCancel} onConfirm={signOutWithCode} />
    );
  }

  return (
    <AlertDialog open onOpenChange={next => (!next ? onCancel() : undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out to use this code</AlertDialogTitle>
          <AlertDialogDescription>
            You&apos;re signed in as {userName}. That account isn&apos;t a judge or official for{' '}
            {showName}. Sign out, and the {humanizeRingsideRole(role)} code will work.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel} disabled={leaving}>
            Stay signed in
          </AlertDialogCancel>
          {/* Not AlertDialogAction: that closes on tap, before the warning can show. */}
          <Button size="lg" onClick={handleContinue} disabled={leaving}>
            {leaving ? 'Signing out…' : 'Sign out and use code'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
