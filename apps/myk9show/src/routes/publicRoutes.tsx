/**
 * Public & Exhibitor Routes - Lazy loaded routes
 *
 * All routes render inside UnifiedAppLayout (sidebar provided by parent).
 * Browse pages are public; exhibitor pages require authentication.
 *
 * Feature-flagged routes (features.* === false) render ComingSoonPage instead
 * of the real component. Flip the flag in src/config/features.ts and redeploy
 * to unlock — no other code changes required.
 */

import { LegacyShowClassCreateRedirect } from './LegacyClassCreateRedirect';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { LegacyShowClassManagementRedirect } from './LegacyClassManagementRedirect';
import { type ReactNode } from 'react';
import { Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { BarChart3, ClipboardList } from 'lucide-react';
import { ProtectedRoute } from '@/context/AuthContext';
import { useAuthContext } from '@/hooks/useAuthContext';
import { PageTransition } from '@/components/common/PageTransition';
import { RoleSurfaceErrorBoundary } from '@/components/common/RoleSurfaceErrorBoundary';
import { SuspenseWrapper } from './utils/SuspenseWrapper';
import { ClassDetailsRedirect } from './ClassDetailsRedirect';
import { MyEntriesRedirect } from './MyEntriesRedirect';
import { ComingSoonPage, type ComingSoonPageProps } from '@/components/common/ComingSoonPage';
import { features } from '@/config/features';
import {
  SHOW_MANAGEMENT_SECTIONS,
  LEGACY_SHOW_SECTION_REDIRECTS,
  type ShowManagementSectionPath,
  type ShowTabAudience,
} from './showManagementSections';
import { resolveShowSectionAdmission } from './showSectionAdmission';
import { LegacyShowSectionRedirect } from './LegacyShowSectionRedirect';
import { useShowManageScope } from '@/hooks/useShowManageScope';

function featurePage(enabled: boolean, page: ReactNode, coming: ComingSoonPageProps): ReactNode {
  return enabled ? (
    <SuspenseWrapper>
      <PageTransition>{page}</PageTransition>
    </SuspenseWrapper>
  ) : (
    <ComingSoonPage {...coming} />
  );
}

// Public page lazy imports
const DogsMasterDetailPage = lazyWithRetry(() => import('@/pages/DogsMasterDetailPage'));
const ClubsMasterDetailPage = lazyWithRetry(() => import('@/pages/ClubsMasterDetailPage'));
const ShowDetailsPage = lazyWithRetry(() => import('@/pages/ShowDetailsPage'));
const ShowsMasterDetailPage = lazyWithRetry(() => import('@/pages/ShowsMasterDetailPage'));
const EntryManagementPage = lazyWithRetry(() => import('@/pages/secretary/EntryManagementPage'));
const ReportsPage = lazyWithRetry(() => import('@/pages/secretary/ReportsPage'));
const ShowAboutPage = lazyWithRetry(() => import('@/pages/secretary/ShowAboutPage'));
const PublicShowResultsTab = lazyWithRetry(() =>
  import('@/components/results/ShowResultsTab').then(m => ({ default: m.ShowResultsTab }))
);
const ShowResultsSection = lazyWithRetry(() => import('@/pages/secretary/ShowResultsSection'));
const TrialDetailsPage = lazyWithRetry(() => import('@/pages/TrialDetailsPage'));
const ClassDetailsPage = lazyWithRetry(() => import('@/pages/ClassDetailsPage'));
const RegistrationWizardPage = lazyWithRetry(() => import('@/pages/RegistrationWizardPage'));
const SubscriptionPage = lazyWithRetry(() => import('@/pages/SubscriptionPage'));
const LegalPage = lazyWithRetry(() => import('@/pages/LegalPage'));
const CredentialsHelpPage = lazyWithRetry(() => import('@/pages/CredentialsHelpPage'));
const FeesPage = lazyWithRetry(() => import('@/pages/FeesPage'));
const AboutPage = lazyWithRetry(() => import('@/pages/AboutPage'));
const SupportTicketPage = lazyWithRetry(() => import('@/pages/SupportTicketPage'));

// Account (merged profile + preferences + settings)
const AccountPage = lazyWithRetry(() => import('@/pages/AccountPage'));
const RequestAccessPage = lazyWithRetry(() => import('@/pages/RequestAccessPage'));
// INTENT: temporary mock show test page (MYK9-2022). Delete with its route when the first real show has run.
const MockShowTestPage = lazyWithRetry(() => import('@/pages/MockShowTestPage'));

// Exhibitor pages
const BrowseShowsPage = lazyWithRetry(() => import('@/pages/BrowseShowsPage'));
const MyEntriesPage = lazyWithRetry(() => import('@/pages/MyEntriesPage'));
const ExhibitorPaymentsPage = lazyWithRetry(
  () => import('@/pages/exhibitor/ExhibitorPaymentsPage')
);
const AnalyticsPage = lazyWithRetry(() => import('@/pages/AnalyticsPage'));

// TV Display
const TVDisplay = lazyWithRetry(() => import('@/pages/TVDisplay'));

// Messages
const ChatPage = lazyWithRetry(() => import('@/features/messages/pages/ChatPage'));

// Notifications history

// Cart and checkout pages
const CartPage = lazyWithRetry(() => import('@/pages/CartPage'));
const CheckoutSuccessPage = lazyWithRetry(() => import('@/pages/CheckoutSuccessPage'));
const CheckoutCancelPage = lazyWithRetry(() => import('@/pages/CheckoutCancelPage'));

const SHOW_MANAGEMENT_SECTION_ELEMENTS: Record<ShowManagementSectionPath, ReactNode> = {
  entries: <EntryManagementPage />,
  results: <ShowResultsSection />,
  reports: <ReportsPage />,
  about: <ShowAboutPage />,
};

function ShowManagementSectionRoute({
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

const dogsRouteElement = (
  <ProtectedRoute>
    <SuspenseWrapper>
      <DogsMasterDetailPage />
    </SuspenseWrapper>
  </ProtectedRoute>
);

// Public: signed-out visitors browse the club directory too. `PageTransition` lives inside
// `MasterDetailRoute`, around the record only, so the list never re-animates.
const clubsRouteElement = (
  <SuspenseWrapper>
    <ClubsMasterDetailPage />
  </SuspenseWrapper>
);

export const PublicRoutes = () => (
  <>
    <Route path="/shows/new" element={<Navigate to="/secretary/create-show/wizard" replace />} />

    {/* The Shows list beside Find Shows or the open show, on wide screens for signed-in
        users (ShowsMasterDetailPage). One layout element for both, so the list stays mounted. */}
    <Route
      element={
        <SuspenseWrapper>
          <ShowsMasterDetailPage />
        </SuspenseWrapper>
      }
    >
      {/* Browse Shows - Allow anonymous browsing */}
      <Route
        path="/shows"
        element={
          <SuspenseWrapper>
            <PageTransition>
              <BrowseShowsPage />
            </PageTransition>
          </SuspenseWrapper>
        }
      />

      <Route
        path="/shows/:id"
        element={
          <SuspenseWrapper>
            <PageTransition>
              <ShowDetailsPage />
            </PageTransition>
          </SuspenseWrapper>
        }
      >
        {SHOW_MANAGEMENT_SECTIONS.map(({ path, audience }) => (
          <Route
            key={path}
            path={path}
            element={
              <ShowManagementSectionRoute section={path} audience={audience}>
                <SuspenseWrapper>{SHOW_MANAGEMENT_SECTION_ELEMENTS[path]}</SuspenseWrapper>
              </ShowManagementSectionRoute>
            }
          />
        ))}
        {/* Every URL the deleted five-link row and the old section nav emitted is
            still a real route; it redirects into the tab that absorbed it, search
            and hash intact, so bookmarks and the sidebar keep working. */}
        {Object.entries(LEGACY_SHOW_SECTION_REDIRECTS).map(([legacyPath, target]) => (
          <Route
            key={legacyPath}
            path={legacyPath}
            element={<LegacyShowSectionRedirect target={target} />}
          />
        ))}
        {/* Retired Class Management page (MYK9-924): its judge and status controls live in the show home's Select classes. */}
        <Route path="classes/:trialId" element={<LegacyShowClassManagementRedirect />} />
        {/* Retired Class Creation page (MYK9-899): bounces into the wizard's add-classes mode. */}
        <Route path="classes/:trialId/create" element={<LegacyShowClassCreateRedirect />} />
      </Route>
    </Route>

    <Route
      path="/shows/:showId/register"
      element={
        <ProtectedRoute>
          {featurePage(features.showRegistration, <RegistrationWizardPage />, {
            title: 'Show Registration',
            description:
              'Online show entry is coming soon. Your dogs and training data will be ready and waiting when it arrives.',
            icon: ClipboardList,
          })}
        </ProtectedRoute>
      }
    />

    <Route
      path="/shows/:showId/trials/:trialId"
      element={
        <ProtectedRoute accountOnly>
          <SuspenseWrapper>
            <PageTransition>
              <TrialDetailsPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    <Route
      path="/trials/:trialId"
      element={
        <ProtectedRoute accountOnly>
          <SuspenseWrapper>
            <PageTransition>
              <TrialDetailsPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    <Route
      path="/shows/:showId/trials/:trialId/classes/:classId"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <ClassDetailsPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    <Route
      path="/shows/:showId/trials/:trialId/classes/:classId/results"
      element={
        <SuspenseWrapper>
          <PageTransition>
            <ClassDetailsPage />
          </PageTransition>
        </SuspenseWrapper>
      }
    />

    <Route
      path="/classes/:classId"
      element={
        <ProtectedRoute>
          <ClassDetailsRedirect />
        </ProtectedRoute>
      }
    />

    {/* Backwards-compat redirects for old URLs */}
    <Route path="/browse-shows" element={<Navigate to="/shows" replace />} />
    <Route path="/shows/browse" element={<Navigate to="/shows" replace />} />

    <Route
      path="/support"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <SupportTicketPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    {/* Legacy My Shows path. The canonical route is /exhibitor/entries; this
        stays as a redirect so old bookmarks and e2e specs resolve. It carries
        the query string and hash across — My Shows reads ?resultEntryId= and
        ?waitlistOffer= from them. */}
    <Route path="/my-entries" element={<MyEntriesRedirect />} />

    {/* Exhibitor pages — flat routes, no separate layout */}
    <Route path="/exhibitor/dashboard" element={<Navigate to="/exhibitor/entries" replace />} />
    <Route path="/exhibitor/profile" element={<Navigate to="/account" replace />} />
    <Route path="/exhibitor/account" element={<Navigate to="/account" replace />} />
    <Route
      path="/exhibitor/analytics"
      element={
        <ProtectedRoute>
          {featurePage(features.analytics, <AnalyticsPage />, {
            title: 'Analytics',
            description: 'Performance analytics and statistics are coming soon.',
            icon: BarChart3,
          })}
        </ProtectedRoute>
      }
    />
    <Route
      path="/exhibitor/entries"
      element={
        <ProtectedRoute>
          {featurePage(features.myEntries, <MyEntriesPage />, {
            title: 'My Shows',
            description:
              'Your entries, dogs, and upcoming shows are ready here when you need them.',
            icon: ClipboardList,
          })}
        </ProtectedRoute>
      }
    />
    <Route
      path="/exhibitor/payments"
      element={
        <ProtectedRoute>
          <ExhibitorPaymentsPage />
        </ProtectedRoute>
      }
    />

    <Route path="/profile" element={<Navigate to="/account" replace />} />

    {/* Account (unified profile + preferences + settings) */}
    <Route
      path="/account"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <AccountPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    {/* INTENT: temporary (MYK9-2022). The page sends anyone outside a test club back to /account. */}
    <Route
      path="/account/mock-show-test"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <MockShowTestPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    <Route
      path="/request-access"
      element={
        <ProtectedRoute accountOnly>
          <SuspenseWrapper>
            <PageTransition>
              <RequestAccessPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    {/* Legacy redirects */}
    <Route path="/settings" element={<Navigate to="/account" replace />} />

    {/* Cart and Checkout */}
    <Route
      path="/cart"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <CartPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    <Route
      path="/checkout/success"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <CheckoutSuccessPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    <Route
      path="/checkout/cancel"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <CheckoutCancelPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    {/* Dogs: one element for both paths, so the list stays mounted beside an open dog. */}
    <Route path="/dogs" element={dogsRouteElement} />
    <Route path="/dogs/:id" element={dogsRouteElement} />

    {/* Clubs: one element for both paths, so the list stays mounted beside an open club. */}
    <Route path="/clubs" element={clubsRouteElement} />
    <Route path="/clubs/:id" element={clubsRouteElement} />

    {/* Feature Pages */}
    <Route path="/preferences" element={<Navigate to="/account" replace />} />

    <Route
      path="/subscription"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <SubscriptionPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    <Route
      path="/registration"
      element={
        <ProtectedRoute>
          <Navigate to="/shows" replace />
        </ProtectedRoute>
      }
    />

    {/* TV Run Order Display — public, no auth required */}
    <Route
      path="/tv/:showId"
      element={
        <SuspenseWrapper>
          <PageTransition>
            <TVDisplay />
          </PageTransition>
        </SuspenseWrapper>
      }
    />

    {/* Messages */}
    <Route
      path="/messages/:showId"
      element={
        <ProtectedRoute>
          <SuspenseWrapper>
            <PageTransition>
              <ChatPage />
            </PageTransition>
          </SuspenseWrapper>
        </ProtectedRoute>
      }
    />

    {/* Legal Pages — public, no auth required */}
    <Route
      path="/terms"
      element={
        <SuspenseWrapper>
          <PageTransition>
            <LegalPage title="Terms of Service" markdownPath="/legal/terms-of-service.md" />
          </PageTransition>
        </SuspenseWrapper>
      }
    />

    <Route
      path="/privacy"
      element={
        <SuspenseWrapper>
          <PageTransition>
            <LegalPage title="Privacy Policy" markdownPath="/legal/privacy-policy.md" />
          </PageTransition>
        </SuspenseWrapper>
      }
    />

    {/*
      INTENT: /sms must stay PUBLIC and reachable without signing in. Mobile
      carriers verify an SMS program's opt-in disclosure by loading a URL
      during A2P 10DLC review; putting this behind auth shows the reviewer a
      login wall and gets the campaign rejected for "opt-in not verifiable."
      See docs/operations/sms-10dlc-registration.md § 3.1.
    */}
    <Route
      path="/sms"
      element={
        <SuspenseWrapper>
          <PageTransition>
            <LegalPage title="SMS Ring Alerts" markdownPath="/legal/sms-alerts.md" />
          </PageTransition>
        </SuspenseWrapper>
      }
    />

    {/*
      INTENT: /fees must stay PUBLIC (MYK9-229). It exists so a club admin can
      forward one URL that answers "why is there a service fee?" verbatim —
      to a treasurer, a board, or an exhibitor who has not signed up. Behind
      auth it stops being shareable and the club is back to paraphrasing, which
      is how "about half is card processing" becomes a claim we never made.
    */}
    <Route
      path="/fees"
      element={
        <SuspenseWrapper>
          <PageTransition>
            <FeesPage />
          </PageTransition>
        </SuspenseWrapper>
      }
    />

    {/* About — public, linked from the landing and app footers */}
    <Route
      path="/about"
      element={
        <SuspenseWrapper>
          <PageTransition>
            <AboutPage />
          </PageTransition>
        </SuspenseWrapper>
      }
    />

    {/* Credentials help — public, no auth required */}
    <Route
      path="/help/credentials"
      element={
        <SuspenseWrapper>
          <PageTransition>
            <CredentialsHelpPage />
          </PageTransition>
        </SuspenseWrapper>
      }
    />
  </>
);
