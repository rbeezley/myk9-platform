import { useSyncExternalStore, type ComponentProps } from 'react';
import { PageShell } from '@/components/common/PageShell';
import { useEmbeddedDetail } from '@/components/layout/embeddedDetail';
import { useAuthContext } from '@/hooks/useAuthContext';
import { getStaleSchemaSnapshot, subscribeStaleSchema } from '@/services/pwa/staleSchemaRecovery';

/**
 * PageShell for pages a signed-out visitor can open. MYK9-3548, MYK9-3581: signed out there is no
 * app shell to clear the fixed header, so the page does. "Signed out" is the session `user`, as the
 * app layout reads it, never the roles, which arrive later. The stale-schema banner sits above the
 * page and clears the header itself. Inside a split pane the outer page has already cleared it.
 */
export function GuestAwarePageShell({
  children,
  maxWidth,
}: Pick<ComponentProps<typeof PageShell>, 'children' | 'maxWidth'>) {
  const { user } = useAuthContext();
  const bannerClearsHeader = useSyncExternalStore(subscribeStaleSchema, getStaleSchemaSnapshot);
  const embedded = useEmbeddedDetail();
  const needsClearance = !user && !bannerClearsHeader && !embedded;
  return (
    <PageShell
      {...(maxWidth ? { maxWidth } : {})}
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
