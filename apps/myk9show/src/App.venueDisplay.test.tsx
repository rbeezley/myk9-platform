import type { ReactNode } from 'react';
import { render, screen } from '@/test/utils/testUtils';
import { queryClient } from '@/lib/queryClient';
import App from './App';

vi.mock('react-router-dom', async importOriginal => {
  const original = await importOriginal<typeof import('react-router-dom')>();
  return { ...original, Outlet: () => <div>Board content</div> };
});

vi.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: null,
    userWithRoles: null,
    rbacLoading: false,
    getUserRoles: () => [],
  }),
}));

vi.mock('@/hooks/useAnnouncementSubscription', () => ({
  useAnnouncementSubscription: vi.fn(),
}));
vi.mock('@/hooks/useMessageSubscription', () => ({ useMessageSubscription: vi.fn() }));
vi.mock('@/hooks/useNotificationMonitor', () => ({ useNotificationMonitor: vi.fn() }));
vi.mock('@/hooks/useThemeSyncOnReconnect', () => ({ useThemeSyncOnReconnect: vi.fn() }));

// App starts these development-only side-effect imports during module evaluation.
// They are unrelated to query-client ownership and must not outlive this test worker.
vi.mock('./utils/debugUtils', () => ({}));
vi.mock('./utils/clearAllStorage', () => ({}));

vi.mock('./components/common/NetworkStatusProvider', () => ({
  NetworkStatusProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./context/AudioSettingsContext', () => ({
  AudioSettingsProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./providers/ReplicationSyncProvider', () => ({
  ReplicationSyncProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./components/navigation/UnsavedChangesRouteGuard', () => ({
  UnsavedChangesRouteGuardProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./components/layout/AppShellMobileNavProvider', () => ({
  AppShellMobileNavProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./components/exhibitor', () => ({
  ExhibitorOnboardingChecker: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./components/common/ErrorBoundary', () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('./components/layout/AppHeader', () => ({ default: () => <div>Private header</div> }));
vi.mock('@/components/notifications/NotificationCenter', () => ({
  NotificationCenter: () => <div>Private notification center</div>,
}));
vi.mock('@/components/notifications/ToastContainer', () => ({
  ToastContainer: () => <div>Private toast</div>,
}));
vi.mock('@/components/layout/AppToaster', () => ({ AppToaster: () => <div>Private toaster</div> }));
vi.mock('@/features/first-download/FirstDownloadGate', () => ({
  FirstDownloadGate: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('./components/pwa/PWAInstallBanner', () => ({ PWAInstallBanner: () => null }));
vi.mock('./components/common/RbacOfflineNotice', () => ({ RbacOfflineNotice: () => null }));
vi.mock('./services/error/GlobalErrorHandler', () => ({
  GlobalErrorHandler: { getInstance: () => ({ initialize: vi.fn() }) },
}));

const UNMOUNTED_ON_BOARD = ['Private header', 'Private notification center'];
// Toast hosts stay mounted (timers and page-change cleanup keep running) but hidden.
const HIDDEN_ON_BOARD = ['Private toast', 'Private toaster'];

describe('App shell on a venue display (MYK9-3303)', () => {
  it.each(['/tv/show-1', '/TV/show-1', '/%74v/show-1'])(
    'shows only the board on %s, none of the personal shell',
    path => {
      render(<App />, { queryClient, initialRoute: path });

      expect(screen.getByText('Board content')).toBeVisible();
      for (const text of UNMOUNTED_ON_BOARD) {
        expect(screen.queryByText(text)).not.toBeInTheDocument();
      }
      for (const text of HIDDEN_ON_BOARD) {
        expect(screen.getByText(text)).not.toBeVisible();
      }
    }
  );

  it('keeps the personal shell on every other page', () => {
    render(<App />, { queryClient, initialRoute: '/my-shows' });

    expect(screen.getByText('Board content')).toBeVisible();
    for (const text of [...UNMOUNTED_ON_BOARD, ...HIDDEN_ON_BOARD]) {
      expect(screen.getByText(text)).toBeVisible();
    }
  });
});
