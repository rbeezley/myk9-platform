import { screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicRoutes } from '@/routes/publicRoutes';
import { SecretaryRoutes } from '@/routes/secretaryRoutes';
import { render } from '@/test/utils/testUtils';
import { ScopeType, UserRole } from '@/types/auth-types';

/**
 * MYK9-2716 through the PRODUCTION route chain: the secretary link, the role guard,
 * the legacy redirect, the section guard and the notice. The unit test renders the
 * notice alone and cannot see a hop that drops the marker or a guard that refuses first.
 */
const fixtures = vi.hoisted(() => {
  const authDefaults = () => ({
    user: { id: 'user-1', email: 'jordan@example.com' } as object | null,
    loading: false,
    rbacLoading: false,
    roles: ['secretary'] as string[],
    userWithRoles: {
      scopes: [{ scopeType: 'club', scopeId: 'club-other', roleId: 'secretary' }],
    } as object | null,
    signOut: vi.fn(),
    getUserRoles: () => ['secretary'],
  });
  const mockAuth = authDefaults();
  return {
    mockAuth,
    reset: () => Object.assign(mockAuth, authDefaults()),
  };
});
const { mockAuth } = fixtures;

beforeEach(fixtures.reset);

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    ...mockAuth,
    isSecretary: mockAuth.roles.includes('secretary'),
    isAdmin: false,
    hasRole: (role: string) => mockAuth.roles.includes(role),
  }),
}));

vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowsQuery: () => ({ data: [{ id: 'show-1', clubId: 'club-a' }], isLoading: false }),
  useShowQuery: (id?: string) => ({
    data: id === 'show-1' ? { id: 'show-1', clubId: 'club-a' } : null,
    isLoading: false,
    isError: false,
    isPlaceholderData: false,
  }),
}));

// The real guard's shape: children only for a viewer holding one required role.
vi.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  ProtectedRoute: ({
    children,
    fallback,
    requiredRole,
  }: {
    children: ReactNode;
    fallback?: ReactNode;
    requiredRole?: string[];
  }) =>
    !requiredRole || requiredRole.some(role => mockAuth.roles.includes(role)) ? (
      <>{children}</>
    ) : (
      (fallback ?? <div data-testid="role-denied" />)
    ),
}));

vi.mock('@/hooks/useGlobalSyncStatus', () => ({ useGlobalSyncStatus: () => ({ status: 'idle' }) }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useNetworkStatus: () => ({ isOnline: true }) }));
vi.mock('@/components/common/PageTransition', () => ({
  PageTransition: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/common/LoadingSkeleton', () => ({
  LoadingSkeleton: () => <div data-testid="loading" />,
}));
vi.mock('@/routes/utils/SuspenseWrapper', () => ({
  SuspenseWrapper: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('@/pages/ShowDetailsPage', async () => {
  const router = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  const { useShowManageGate } = await import('@/pages/ShowDetailsPage.viewer');
  const { NotShowManagerNotice: Notice } = await import('@/components/shows/NotShowManagerNotice');
  return {
    default: function MockShowDetailsPage() {
      const location = router.useLocation();
      const canManage = useShowManageGate('club-a');
      return (
        <div>
          <div data-testid="landed-at">
            {location.pathname}
            {location.search}
          </div>
          <Notice visible={!canManage} />
          <router.Outlet />
        </div>
      );
    },
  };
});

vi.mock('@/pages/secretary/ShowCreationWizardPage', () => ({
  default: () => <div data-testid="wizard" />,
}));
vi.mock('@/pages/secretary/EntryManagementPage', () => ({
  default: () => <div data-testid="section-entries" />,
}));
vi.mock('@/pages/secretary/ReportsPage', () => ({
  default: () => <div data-testid="section-reports" />,
}));
vi.mock('@/pages/secretary/ShowResultsSection', () => ({
  default: () => <div data-testid="section-results" />,
}));
vi.mock('@/pages/secretary/ShowAboutPage', () => ({
  default: () => <div data-testid="section-about" />,
}));

function renderAt(initialRoute: string) {
  return render(
    <Routes>
      {PublicRoutes()}
      {SecretaryRoutes()}
    </Routes>,
    { initialRoute }
  );
}

async function expectLandedAt(expected: string) {
  const probe = await screen.findByTestId('landed-at');
  await waitFor(() => expect(probe.textContent).toBe(expected));
}

describe('a secretary link opened by an account that does not manage the show', () => {
  it.each([
    ['/secretary/shows/show-1', '/shows/show-1'],
    ['/secretary/shows/show-1/results', '/shows/show-1'],
    ['/secretary/shows/show-1/entries', '/shows/show-1'],
    ['/secretary/shows/show-1/reports', '/shows/show-1'],
    ['/secretary/shows/show-1/about', '/shows/show-1'],
    ['/secretary/shows/show-1/edit', '/shows/show-1?edit=true'],
    ['/secretary/shows/show-1/classes/trial-1', '/shows/show-1?select=classes&trialId=trial-1'],
    ['/secretary/shows/show-1/classes/trial-1/create', '/shows/show-1'],
  ])('names the account on the page %s lands on', async (link, landed) => {
    renderAt(link);

    await expectLandedAt(landed);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You are signed in as jordan@example.com'
    );
  });

  it('names the account for an exhibitor-only account the role guard refuses', async () => {
    mockAuth.roles = ['exhibitor'];
    mockAuth.userWithRoles = { scopes: [] };

    renderAt('/secretary/shows/show-1/results');

    await expectLandedAt('/shows/show-1');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You are signed in as jordan@example.com'
    );
    expect(screen.queryByTestId('role-denied')).not.toBeInTheDocument();
  });

  it('leaves the show manager on the section they asked for, with no notice', async () => {
    mockAuth.userWithRoles = {
      scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'club-a', roleId: UserRole.SECRETARY }],
    };

    renderAt('/secretary/shows/show-1/results');

    await expectLandedAt('/shows/show-1/results');
    expect(screen.getByTestId('section-results')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('the legacy class bookmarks for a show manager', () => {
  beforeEach(() => {
    mockAuth.userWithRoles = {
      scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'club-a', roleId: UserRole.SECRETARY }],
    };
  });

  it('still opens Select classes on the show home, with no notice', async () => {
    renderAt('/secretary/shows/show-1/classes/trial-1');

    await expectLandedAt('/shows/show-1?select=classes&trialId=trial-1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('still opens the add-classes wizard', async () => {
    renderAt('/secretary/shows/show-1/classes/trial-1/create');

    expect(await screen.findByTestId('wizard')).toBeInTheDocument();
  });
});

describe('Switch account', () => {
  it('signs out toward sign-in with the show as the return target', async () => {
    renderAt('/secretary/shows/show-1/results');

    const { default: userEvent } = await import('@testing-library/user-event');
    await userEvent.click(await screen.findByRole('button', { name: 'Switch account' }));
    // A secretary's sign-out is guarded (MYK9-202); confirming it is the same path the account menu takes.
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out anyway' }));

    await waitFor(() =>
      expect(mockAuth.signOut).toHaveBeenCalledWith('/sign-in?redirectTo=%2Fshows%2Fshow-1')
    );
  });
});
