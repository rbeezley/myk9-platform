import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useGlobalSyncStatus } from '@/hooks/useGlobalSyncStatus';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { SignOutWarningDialog } from '@/components/layout/SignOutWarningDialog';
import type { SignOutWarningContext } from '@/components/layout/signOutGuard';
import { resolveSignOutWarning } from '@/components/layout/signOutWarning';
import { buildSignInPathForRedirect } from '@/pages/SignInPage.helpers';
import { SECRETARY_LINK_STATE_KEY } from '@/routes/showRouteRedirects';

interface NotShowManagerNoticeProps {
  /** True once the viewer's roles are known and they do not manage this show. */
  visible: boolean;
}

/**
 * MYK9-2716: a signed-in person who opened a secretary link for a show they do not
 * manage lands on the public show page. Say why, name the account, and offer to switch.
 * Switching uses the same guarded sign-out as the account menu (MYK9-202).
 */
export function NotShowManagerNotice({ visible }: NotShowManagerNoticeProps) {
  const { state } = useLocation();
  const fromSecretaryLink = Boolean(
    (state as Record<string, unknown> | null)?.[SECRETARY_LINK_STATE_KEY]
  );
  // The provider-backed hooks live in the inner component so a plain visit pays nothing.
  return visible && fromSecretaryLink ? <SwitchAccountNotice /> : null;
}

function SwitchAccountNotice() {
  const { user, signOut, getUserRoles } = useAuthContext();
  const { pathname, search } = useLocation();
  const globalSync = useGlobalSyncStatus();
  const networkStatus = useNetworkStatus();
  const [warning, setWarning] = useState<SignOutWarningContext | null>(null);
  if (!user) return null;

  const isOffline = !networkStatus.isOnline || globalSync.status === 'offline';
  const account = user.email ?? 'this account';
  // After switching, sign in lands back on the show the link pointed at.
  const returnTo = buildSignInPathForRedirect(`${pathname}${search}`);

  const handleSwitch = () => {
    void resolveSignOutWarning({ isOffline, roles: getUserRoles() }).then(next => {
      if (next) setWarning(next);
      else void signOut(returnTo);
    });
  };

  return (
    <>
      <div
        role="alert"
        className="mx-auto my-4 flex w-full max-w-3xl flex-col gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <h2 className="font-semibold">You are signed in as {account}</h2>
          <p className="text-sm text-muted-foreground">
            This account does not manage this show, so Show Desk and the secretary pages are not
            available to it. Switch to the account that is this show&apos;s secretary to open them.
          </p>
        </div>
        <Button variant="outline" className="min-h-11 shrink-0" onClick={handleSwitch}>
          Switch account
        </Button>
      </div>
      <SignOutWarningDialog
        context={warning}
        onCancel={() => setWarning(null)}
        onConfirm={() => {
          setWarning(null);
          void signOut(returnTo);
        }}
      />
    </>
  );
}
