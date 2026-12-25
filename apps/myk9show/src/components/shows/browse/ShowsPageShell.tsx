import { useSyncExternalStore, type ReactNode } from 'react';
import { PageShell } from '@/components/common/PageShell';
import { useAuthContext } from '@/hooks/useAuthContext';
import { getStaleSchemaSnapshot, subscribeStaleSchema } from '@/services/pwa/staleSchemaRecovery';

/**
 * The Shows page's shell. MYK9-3548: signed out there is no app shell to clear the fixed header,
 * so the page does. "Signed out" is the session `user`, as the app layout reads it, never the
 * roles, which arrive later. The stale-schema banner sits above the page and clears the header
 * itself.
 */
export function ShowsPageShell({ children }: { children: ReactNode }) {
  const { user } = useAuthContext();
  const bannerClearsHeader = useSyncExternalStore(subscribeStaleSchema, getStaleSchemaSnapshot);
  const needsClearance = !user && !bannerClearsHeader;
  return (
    <PageShell
      {...(needsClearance
        ? {
            className: 'pt-[calc(var(--app-header-height,3rem)+var(--app-shell-page-gap,1.5rem))]',
          }
        : {})}
    >
      {children}
    </PageShell>
  );
}
