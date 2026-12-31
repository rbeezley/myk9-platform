import {
  useRefreshOnAttendedShowLoaded,
  useSyncAccountRegistration,
} from '@/hooks/useSyncAccountRegistration';
import { useDropSignedOutDevicePush } from '@/hooks/useDropSignedOutDevicePush';
import { useRestoreDevicePush } from '@/hooks/useRestoreDevicePush';
import { PendingLinkSignOutGate } from '@/features/auth/PendingLinkSignOutGate';
import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { isVenueDisplayPath } from '@/utils/venueDisplayRoutes';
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
import { UserDataInitializer } from '@/components/auth/UserDataInitializer';
import { DirectoryAccessReconciler } from '@/features/clubs/DirectoryAccessReconciler';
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
import { DeferredMessageCenter } from '@/components/layout/deferredShellPanels';
import { ToastContainer } from '@/components/notifications/ToastContainer';
import { AppToaster } from '@/components/layout/AppToaster';
import { StepUpReauthHost } from '@/features/step-up/StepUpReauthDialog';

// Exhibitor Onboarding
import { ExhibitorOnboardingChecker } from './components/exhibitor';

// PWA Install
import { PWAInstallBanner } from './components/pwa/PWAInstallBanner';
import { IncidentNotice } from './features/incident-notice/IncidentNotice';
import { StaleSchemaBanner } from './components/common/StaleSchemaBanner';
import { RbacOfflineNotice } from './components/common/RbacOfflineNotice';
import { NewRoleStepBanner } from './components/exhibitor/NewRoleStepBanner';

// Error Handling
import { GlobalErrorHandler } from './services/error/GlobalErrorHandler';
import { ScoresNotSentNotice } from '@/features/at-show/scoresNotSent/ScoresNotSentNotice';
import { ScoreReporters } from '@/features/at-show/scoresNotSent/ScoreReporters';
import { FirstDownloadGate } from '@/features/first-download/FirstDownloadGate';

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

function DevicePushInitializer() {
  useDropSignedOutDevicePush();
  useRestoreDevicePush();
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
          <DirectoryAccessReconciler />
          <PeopleContactCleanupInitializer />
          <DevicePushInitializer />
          <AnnouncementSubscriptionInitializer />
          <MessageSubscriptionInitializer />
          <NotificationMonitorInitializer />
          <AccountNotificationsInitializer />
          <ThemeSyncInitializer />
          <SyncAccountInitializer />
          <AppHeartbeatInitializer />
          <PendingLinkSignOutGate>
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
                            {/* Outside the first-download gate: a download that cannot finish
                              during an outage is exactly when this must show. */}
                            <IncidentNotice />
                            <FirstDownloadGate>
                              <PWAInstallBanner />
                              <RbacOfflineNotice />
                              <AppHeader />
                              <StaleSchemaBanner />
                              <RingsideReturnBar />
                              <DeferredMessageCenter />
                              <ScoresNotSentNotice />
                              <StepUpReauthHost />
                              <Outlet />
                              {/* After the page, not before: the notice sits in flow at the
                                end of the document so it reserves its own room there and
                                never covers a page's last control (MYK9-1131). */}
                              <NewRoleStepBanner />
                            </FirstDownloadGate>
                          </>
                        )}
                      </div>
                    </AppShellMobileNavProvider>
                  </ErrorBoundary>
                </ExhibitorOnboardingChecker>
              </UnsavedChangesRouteGuardProvider>
            </AudioSettingsProvider>
          </PendingLinkSignOutGate>
        </AuthProvider>
      </ReplicationSyncProvider>
    </NetworkStatusProvider>
  );
}

export default App;
