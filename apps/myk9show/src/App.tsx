import {
  useRefreshOnAttendedShowLoaded,
  useSyncAccountRegistration,
} from '@/hooks/useSyncAccountRegistration';
import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { isVenueDisplayPath } from '@/utils/venueDisplayRoutes';
import { useClearNoticesOnVenueDisplay } from '@/hooks/useClearNoticesOnVenueDisplay';
import { useVenueDisplayDocumentBoundary } from '@/hooks/useVenueDisplayDocumentBoundary';
import { AppErrorFallback as ErrorFallback } from './components/common/AppErrorFallback';

import { logger } from '@/services/LoggingService';
import { AppShellMobileNavProvider } from './components/layout/AppShellMobileNavProvider';

// Components
import AppHeader from './components/layout/AppHeader';
import ErrorBoundary from './components/common/ErrorBoundary';
import { NetworkStatusProvider } from './components/common/NetworkStatusProvider';

// Context
import { AuthProvider } from './context/AuthContext';
import { useAppHeartbeat } from './features/admin-system-health/useAppHeartbeat';
import { useAuthContext } from '@/hooks/useAuthContext';
import {
  shouldLoadPeopleDirectory,
  keepPeopleDirectoryPurged,
  areRolesResolved,
} from '@/services/database/users/peopleDirectoryAccess';
import { useAnnouncementSubscription } from '@/hooks/useAnnouncementSubscription';
import { useMessageSubscription } from '@/hooks/useMessageSubscription';
import { useNotificationMonitor } from '@/hooks/useNotificationMonitor';
import { useAccountNotifications } from '@/hooks/useAccountNotifications';
import { useThemeSyncOnReconnect } from '@/hooks/useThemeSyncOnReconnect';
import { AudioSettingsProvider } from './context/AudioSettingsContext';
import { ReplicationSyncProvider } from './providers/ReplicationSyncProvider';

import { UnsavedChangesRouteGuardProvider } from './components/navigation/UnsavedChangesRouteGuard';

// Notification System
import { RingsideReturnBar } from '@/features/at-show/menu/RingsideReturnBar';
import { NotificationCenter } from '@/components/notifications/NotificationCenter';
import { ToastContainer } from '@/components/notifications/ToastContainer';
import { AppToaster } from '@/components/layout/AppToaster';
import { StepUpReauthHost } from '@/features/step-up/StepUpReauthDialog';

// Exhibitor Onboarding
import { ExhibitorOnboardingChecker } from './components/exhibitor';

// PWA Install
import { PWAInstallBanner } from './components/pwa/PWAInstallBanner';
import { StaleSchemaBanner } from './components/common/StaleSchemaBanner';
import { RbacOfflineNotice } from './components/common/RbacOfflineNotice';
import { NewRoleStepBanner } from './components/exhibitor/NewRoleStepBanner';

// Error Handling
import { GlobalErrorHandler } from './services/error/GlobalErrorHandler';
import { ScoresNotSentNotice } from '@/features/at-show/scoresNotSent/ScoresNotSentNotice';
import { ScoreReporters } from '@/features/at-show/scoresNotSent/ScoreReporters';

// Debug utilities - only load in development
if (import.meta.env.DEV) {
  import('./utils/debugUtils');
  import('./utils/clearAllStorage');
  // Storage benchmarking disabled to reduce performance overhead for minimal data scenarios
  // Uncomment the lines below if you need to benchmark storage performance
  // import('./utils/storage-benchmarking').then(({ runStorageBenchmark }) => {
  //   // Run storage benchmark after a delay to avoid blocking startup
  //   setTimeout(runStorageBenchmark, 3000);
  // }).catch(error => {
  //   logger.warn('Failed to load storage benchmarking:', 'app', {}, error as Error);
  // });
}

// Track initialization to prevent duplicate runs in StrictMode
const initializationState = {
  errorHandler: false,
};

// Loads users whenever the authenticated user changes (e.g. after login).
// Must render inside AuthProvider.
function UserDataInitializer() {
  const { user, userWithRoles, rbacLoading } = useAuthContext();
  // SA-008: only management surfaces consume the people directory. Gate the
  // bulk fetch so a plain-exhibitor session never loads it. Re-runs if roles
  // resolve after `user` (RBAC loads async).
  const shouldLoad = shouldLoadPeopleDirectory(userWithRoles?.roles);
  // Roles are only truly resolved when RBAC finished AND userWithRoles is set —
  // `!rbacLoading` alone is true during the initial auth window (see helper).
  const rolesResolved = areRolesResolved({ rbacLoading, hasUserWithRoles: !!userWithRoles });

  React.useEffect(() => {
    if (!user) return;

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    const run = async () => {
      const { useUserStore } = await import('./store/userStore');
      if (cancelled) return;

      if (shouldLoad) {
        try {
          // This app-wide preload supports names and owner pickers on every
          // management route. Role labels are loaded by the role-aware surfaces
          // themselves; skipping them here keeps code-before-migration previews
          // from requesting an RPC that has not been deployed yet.
          await useUserStore.getState().loadUsers({ includeRoleLabels: false });
        } catch (error) {
          logger.error('Failed to load user data after auth:', 'app', {}, error as Error);
        }
        return;
      }

      // SA-008: non-management session. Wait until roles ACTUALLY resolve (not
      // just !rbacLoading — that is true too early), then keep any people
      // directory a prior management session persisted in this browser
      // (myk9show-user-storage, async IndexedDB) purged — now and on rehydration.
      if (!rolesResolved) return;

      const stop = keepPeopleDirectoryPurged(
        {
          getPeopleCount: () => useUserStore.getState().people.length,
          clearPeople: () => useUserStore.getState().setUsers([]),
          subscribe: listener => useUserStore.subscribe(listener),
        },
        { rolesResolved: true, canLoadDirectory: false }
      );
      if (cancelled) stop();
      else unsubscribe = stop;
    };

    run();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [user, shouldLoad, rolesResolved]);

  return null;
}

// MYK9-2255: once per app start, strip contact details a failed sign-out left on sent
// show-desk rows. A dynamic import keeps the people store out of the startup bundle.
function PeopleContactCleanupInitializer() {
  React.useEffect(() => {
    void import('@/services/database/users/signOutPeopleRedaction')
      .then(m => m.redactPeopleContactsOnStart())
      .catch(error =>
        logger.error('Could not start the people contact cleanup', 'app', {}, error as Error)
      );
  }, []);
  return null;
}

function AnnouncementSubscriptionInitializer() {
  useAnnouncementSubscription();
  return null;
}

function MessageSubscriptionInitializer() {
  useMessageSubscription();
  return null;
}

function NotificationMonitorInitializer() {
  useNotificationMonitor();
  return null;
}

function AccountNotificationsInitializer() {
  useAccountNotifications();
  return null;
}

function SyncAccountInitializer() {
  useSyncAccountRegistration();
  useRefreshOnAttendedShowLoaded();
  return null;
}

function AppHeartbeatInitializer() {
  useAppHeartbeat();
  return null;
}

function ThemeSyncInitializer() {
  useThemeSyncOnReconnect();
  return null;
}

function App() {
  const { pathname } = useLocation();
  const isVenueDisplay = isVenueDisplayPath(pathname);
  useVenueDisplayDocumentBoundary(pathname);
  useClearNoticesOnVenueDisplay(isVenueDisplay);

  // Initialize global error handler - deferred to not block initial render
  React.useEffect(() => {
    if (initializationState.errorHandler) return;
    initializationState.errorHandler = true;

    // Defer heavy error handler setup to idle time
    const initErrorHandler = () => {
      const globalErrorHandler = GlobalErrorHandler.getInstance();
      globalErrorHandler.initialize();
    };

    // Use requestIdleCallback if available, otherwise setTimeout
    if ('requestIdleCallback' in window) {
      const idleId = window.requestIdleCallback(initErrorHandler, { timeout: 2000 });
      return () => window.cancelIdleCallback(idleId);
    } else {
      const timeoutId = setTimeout(initErrorHandler, 100);
      return () => clearTimeout(timeoutId);
    }
  }, []);

  // Club data initialization is handled by useStoreSubscriptions in ReplicationSyncProvider

  return (
    <NetworkStatusProvider>
      <ReplicationSyncProvider autoSync={true} syncOnReconnect={true}>
        <AuthProvider>
          <UserDataInitializer />
          <PeopleContactCleanupInitializer />
          <AnnouncementSubscriptionInitializer />
          <MessageSubscriptionInitializer />
          <NotificationMonitorInitializer />
          <AccountNotificationsInitializer />
          <ThemeSyncInitializer />
          <SyncAccountInitializer />
          <AppHeartbeatInitializer />
          <AudioSettingsProvider>
            <UnsavedChangesRouteGuardProvider>
              <ExhibitorOnboardingChecker>
                <ErrorBoundary
                  level="page"
                  context="Application"
                  fallback={({ error, resetErrorBoundary }) => (
                    <ErrorFallback error={error} resetErrorBoundary={resetErrorBoundary} />
                  )}
                >
                  <AppShellMobileNavProvider>
                    <div className="min-h-screen transition-colors duration-300 bg-background text-foreground">
                      {/* Background score reporting renders nothing and keeps
                            running on every route. */}
                      <ScoreReporters />
                      {/* Toast hosts stay mounted on every route, so their dismiss
                            timers and page-change cleanup keep running. On a venue
                            display they are hidden: a toast raised there expires
                            unseen instead of replaying on the next personal page,
                            and a notice that waits on a choice is still there
                            afterwards (MYK9-3303). */}
                      <div hidden={isVenueDisplay || undefined} data-testid="app-toast-hosts">
                        <AppToaster />
                        <ToastContainer />
                      </div>
                      {isVenueDisplay ? (
                        // A venue display is a public screen: only the board, never
                        // the header, account, notifications or prompts of whoever
                        // is signed in on the device driving it (MYK9-3303).
                        <Outlet />
                      ) : (
                        <>
                          <PWAInstallBanner />
                          <RbacOfflineNotice />
                          <AppHeader />
                          <StaleSchemaBanner />
                          <RingsideReturnBar />
                          <NotificationCenter />
                          <ScoresNotSentNotice />
                          <StepUpReauthHost />
                          <Outlet />
                          {/* After the page, not before: the notice sits in flow at the
                                end of the document so it reserves its own room there and
                                never covers a page's last control (MYK9-1131). */}
                          <NewRoleStepBanner />
                        </>
                      )}
                    </div>
                  </AppShellMobileNavProvider>
                </ErrorBoundary>
              </ExhibitorOnboardingChecker>
            </UnsavedChangesRouteGuardProvider>
          </AudioSettingsProvider>
        </AuthProvider>
      </ReplicationSyncProvider>
    </NetworkStatusProvider>
  );
}

export default App;
