/**
 * MYK9-3717 — a judge signed in as themselves, on an account the show does not know, reads "No
 * Entries Yet" for a class that may be full: the server reads by the account. Say what to do.
 * Mounted only on that empty state, and silent unless the account is known to have no staff access.
 */
import { useQuery } from '@tanstack/react-query';
import { SignOutWarningDialog } from '@/components/layout/SignOutWarningDialog';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { accountCanWorkShow } from '@/pages/accountCanWorkShow';
import { useSignOutForCode } from '@/pages/useSignOutForCode';

export function EmptyClassSignOutNote({ showId }: { showId: string | undefined }) {
  const { user, userWithRoles, hasRole, personIdentityState } = useAuthContext();
  // A code holder is anonymous and already reads by the code.
  const accountId = user && user.is_anonymous !== true ? user.id : null;
  const { data: canWork, isFetchedAfterMount } = useQuery({
    queryKey: [
      'account-can-work-show',
      showId,
      accountId,
      userWithRoles?.databaseUserId,
      userWithRoles?.scopes,
      personIdentityState,
    ],
    queryFn: () =>
      accountCanWorkShow(showId as string, userWithRoles, hasRole, personIdentityState),
    enabled: Boolean(showId && accountId && userWithRoles),
    // The secretary may have just assigned them: ask again on each visit.
    refetchOnMount: 'always',
  });

  // A remembered "no" is not offered: only this visit's answer.
  if (!accountId || !isFetchedAfterMount || canWork !== false) return null;
  return <SignOutNote />;
}

function SignOutNote() {
  const { leaving, warning, start, confirm, stop } = useSignOutForCode();
  return (
    <div className="mt-2 flex max-w-sm flex-col items-center gap-2">
      <p className="m-0 text-sm font-medium text-foreground">
        Scoring this class? Sign out and enter the judge&apos;s code.
      </p>
      <Button size="lg" onClick={start} disabled={leaving}>
        {leaving ? 'Signing out…' : 'Sign out and use code'}
      </Button>
      {warning && <SignOutWarningDialog context={warning} onCancel={stop} onConfirm={confirm} />}
    </div>
  );
}
