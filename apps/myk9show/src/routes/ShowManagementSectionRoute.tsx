import type { ReactNode } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { useAuthContext } from '@/hooks/useAuthContext';
import { RoleSurfaceErrorBoundary } from '@/components/common/RoleSurfaceErrorBoundary';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { SuspenseWrapper } from './utils/SuspenseWrapper';
import type { ShowManagementSectionPath, ShowTabAudience } from './showManagementSections';
import { resolveShowSectionAdmission } from './showSectionAdmission';

const PublicShowResultsTab = lazyWithRetry(() =>
  import('@/components/results/ShowResultsTab').then(m => ({ default: m.ShowResultsTab }))
);

export function ShowManagementSectionRoute({
  section,
  audience,
  children,
}: {
  section: ShowManagementSectionPath;
  /** Who the section names (`SHOW_TABS`); admission is by viewer, then path. */
  audience: ShowTabAudience;
  children: ReactNode;
}) {
  const { id } = useParams<{ id?: string }>();
  const canonicalShowPath = id ? `/shows/${id}` : '/shows';
  const { state: linkState } = useLocation();
  const { user, loading: authLoading, rbacLoading } = useAuthContext();
  // Same gate the page bodies use, so the route and the surface it admits can
  // never disagree about who manages this show.
  const manageScope = useShowManageScope(id);

  if (authLoading) return null;
  if (!user) {
    // MYK9-2697 (owner, 2026-12-01): a signed-out visitor at the results link sees the public,
    // anonymised results (view_public_entry_results), not the show's front page. Every other
    // section still sends them to the front page.
    const signedOut = resolveShowSectionAdmission({
      section,
      audience,
      viewer: { signedIn: false, canManage: false, exhibitorAdmitted: false },
    });
    if (signedOut === 'public-results' && id) {
      return (
        <SuspenseWrapper>
          <PublicShowResultsTab showId={id} />
        </SuspenseWrapper>
      );
    }
    return <Navigate to={canonicalShowPath} replace />;
  }

  // Hold — never redirect — while ownership is still resolving. Redirecting on a
  // transient state bounces a legitimate secretary off their own show on every
  // cold deep link.
  if (manageScope.status === 'resolving') return null;

  // Two different transient states used to be collapsed into one `rbacLoading`
  // check here, and each way of writing that check broke the other:
  //
  // - `if (rbacLoading) return null` UNMOUNTS the section on every warm refresh.
  //   `useRbacLifecycle` re-runs `load()` on focus, on every `online` event and on
  //   a 15-minute safety net, and `load()` sets `isLoading: true` while PRESERVING the
  //   roles it already holds. A secretary on Entries lost their bulk selection,
  //   search, page index, open detail pane and scroll position on every
  //   refresh, and at a venue on every reconnect. Since MYK9-630 phase 2 these
  //   routes are the only door to the six tabs, so it covered all of them.
  // - Narrowing it to `rbacLoading && !userWithRoles` let the COLD auth window
  //   through instead. `useShowManageScope` computes `couldManageSomeShow` from
  //   `isSecretary` / `hasRole(CLUB_ADMIN)`, which are false until RBAC lands
  //   even though `userWithRoles` is already non-null, and answers a confident
  //   `status: 'resolved', canManage: false`. The redirect below then bounced a
  //   real secretary off their own show. Seen in a browser walk: every tab
  //   landed back on `/shows/:id`.
  //
  // So the check moved to where the damage is. `canManage === true` is never
  // wrong (it needs a real club-scoped grant), so an admitted viewer is NEVER
  // unmounted. A *negative* verdict is only acted on once RBAC has settled;
  // until then we hold, which is the honest answer while identity is in flight.
  //
  // `rbacLoading` alone, and deliberately: a `!userWithRoles` conjunct here
  // would never terminate. `AuthContext`'s composite `loading` already carries
  // `(rbacIsLoading && !userWithRoles)`, so by this line a null `userWithRoles`
  // means RBAC has SETTLED with zero roles — an RPC error, or a cold offline
  // boot with no cache. That is terminal, not transient, and holding on it left
  // all seven management URLs showing a hero and nothing else, forever.
  // Phase 1a: every section names the manager audience, so the exhibitor
  // admission (entries, history or ringside access) is not consulted yet; the
  // section's audience is what decides, not a path list in this component.
  const admission = resolveShowSectionAdmission({
    section,
    audience,
    viewer: { signedIn: true, canManage: manageScope.canManage, exhibitorAdmitted: false },
  });
  if (admission !== 'admit') {
    return rbacLoading ? null : <Navigate to={canonicalShowPath} replace state={linkState} />;
  }

  // Show-management URLs live in the public show route tree, but once authorized
  // this surface is secretary work and should report with secretary context.
  return <RoleSurfaceErrorBoundary surface="secretary">{children}</RoleSurfaceErrorBoundary>;
}
