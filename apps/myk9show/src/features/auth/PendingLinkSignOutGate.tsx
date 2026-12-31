import type { ReactNode } from 'react';
import { usePendingLinkSignOut } from './usePendingLinkSignOut';

/**
 * MYK9-3843: ends an unused emailed link's sign-in, and takes the app off screen while it
 * does, so the account is not readable during a slow (offline) sign-out.
 */
export function PendingLinkSignOutGate({ children }: { children: ReactNode }) {
  const ending = usePendingLinkSignOut();
  if (!ending) return <>{children}</>;
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <p role="status" className="text-center text-muted-foreground">
        The time to set a password ran out. Signing you out…
      </p>
    </main>
  );
}
