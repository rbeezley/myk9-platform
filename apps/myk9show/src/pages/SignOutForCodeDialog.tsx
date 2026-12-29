/**
 * SignOutForCodeDialog — MYK9-3677. A signed-in account with no staff access to the show typed a
 * judge, steward or admin code. Say so plainly, and do the sign-out for them.
 */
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
import type { UserRole as RingsideRole } from '@myk9/ringside';
import { humanizeRingsideRole } from './SmartSignInPage.helpers';
import { useSignOutForCode } from './useSignOutForCode';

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
  const { leaving, warning, start, confirm } = useSignOutForCode({ passcode, onStop: onCancel });

  if (warning) {
    return <SignOutWarningDialog context={warning} onCancel={onCancel} onConfirm={confirm} />;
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
          <Button size="lg" onClick={start} disabled={leaving}>
            {leaving ? 'Signing out…' : 'Sign out and use code'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
