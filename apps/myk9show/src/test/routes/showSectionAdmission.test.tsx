import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicRoutes } from '@/routes/publicRoutes';
import { ScopeType, UserRole } from '@/types/auth-types';

/**
 * Admission through the PRODUCTION route tree (docs/plan-one-show-page.md, phase 1a):
 * the viewer decides first, the path second. A signed-out visitor on /results
 * keeps the public results page; every other section sends a signed-out visitor,
 * or an exhibitor with no manage scope, to the show's front page.
 */
const fixtures = vi.hoisted(() => {
  const defaults = (): {
    user: object | null;
    loading: boolean;
    rbacLoading: boolean;
    hasRole: (role: string) => boolean;
    userWithRoles: object | null;
  } => ({
    user: { id: 'user-1' },
    loading: false,
    rbacLoading: false,
    hasRole: () => false,
    userWithRoles: { scopes: [] },
  });
  const mockAuth = defaults();
  return { mockAuth, reset: (): void => void Object.assign(mockAuth, defaults()) };
});
const { mockAuth } = fixtures;
beforeEach(fixtures.reset);

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => mockAuth }));
vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowsQuery: () => ({ data: [{ id: 'show-1', clubId: 'club-a' }], isLoading: false }),
  useShowQuery: () => ({
    data: { id: 'show-1', clubId: 'club-a' },
    isLoading: false,
    isError: false,
    isPlaceholderData: false,
  }),
}));
vi.mock('@/context/AuthContext', () => ({
  ProtectedRoute: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/common/PageTransition', () => ({
  PageTransition: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/routes/utils/SuspenseWrapper', () => ({
  SuspenseWrapper: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/pages/ShowDetailsPage', async () => {
  const router = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    default: function MockShowDetailsPage() {
      const location = router.useLocation();
      return (
        <div>
          <div data-testid="location">{location.pathname}</div>
          <router.Outlet />
        </div>
      );
    },
  };
});
vi.mock('@/components/results/ShowResultsTab', () => ({
  ShowResultsTab: ({ showId }: { showId: string }) => (
    <div data-testid="public-results">{showId}</div>
  ),
}));
vi.mock('@/pages/ClassDetailsPage', () => ({
  default: () => <div data-testid="class-details" />,
}));
vi.mock('@/pages/secretary/EntryManagementPage', () => ({
  default: () => <div data-testid="section-entries" />,
}));
vi.mock('@/pages/secretary/NeedsAttentionPage', () => ({
  default: () => <div data-testid="section-attention" />,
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

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>{PublicRoutes()}</Routes>
    </MemoryRouter>
  );
}

const SECRETARY_SCOPES = [
  { scopeType: ScopeType.CLUB, scopeId: 'club-a', roleId: UserRole.SECRETARY },
];

describe('a signed-out visitor', () => {
  beforeEach(() => {
    mockAuth.user = null;
    mockAuth.userWithRoles = null;
  });

  it('keeps the public results page on /shows/:id/results', async () => {
    renderAt('/shows/show-1/results');
    expect(await screen.findByTestId('public-results')).toHaveTextContent('show-1');
    expect(screen.queryByTestId('section-results')).not.toBeInTheDocument();
  });

  it("still opens a released class's public results page", async () => {
    renderAt('/shows/show-1/trials/trial-1/classes/class-1/results');
    expect(await screen.findByTestId('class-details')).toBeInTheDocument();
    expect(screen.queryByTestId('public-results')).not.toBeInTheDocument();
  });

  it.each(['about', 'entries', 'reports'])(
    'is sent from /shows/:id/%s to the show front page',
    async section => {
      renderAt(`/shows/show-1/${section}`);
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/shows/show-1'));
      expect(screen.queryByTestId(`section-${section}`)).not.toBeInTheDocument();
    }
  );
});

describe('a signed-in exhibitor with no manage scope', () => {
  it.each(['about', 'attention', 'entries', 'reports', 'results'])(
    'is bounced from /shows/:id/%s to the show front page',
    async section => {
      renderAt(`/shows/show-1/${section}`);
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/shows/show-1'));
      expect(screen.queryByTestId(`section-${section}`)).not.toBeInTheDocument();
      expect(screen.queryByTestId('public-results')).not.toBeInTheDocument();
    }
  );
});

describe('the secretary of the club', () => {
  it.each(['about', 'attention', 'entries', 'reports', 'results'])(
    'is admitted to /shows/:id/%s',
    async section => {
      mockAuth.hasRole = (role: string) => role === 'secretary';
      mockAuth.userWithRoles = { scopes: SECRETARY_SCOPES };
      renderAt(`/shows/show-1/${section}`);
      expect(await screen.findByTestId(`section-${section}`)).toBeInTheDocument();
    }
  );
});

describe('a secretary with no scope for this club', () => {
  it.each(['attention', 'reports', 'results'])(
    'is bounced from /shows/:id/%s to the show front page',
    async section => {
      mockAuth.hasRole = (role: string) => role === 'secretary';
      mockAuth.userWithRoles = {
        scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'club-b', roleId: UserRole.SECRETARY }],
      };
      renderAt(`/shows/show-1/${section}`);
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/shows/show-1'));
      expect(screen.queryByTestId(`section-${section}`)).not.toBeInTheDocument();
    }
  );
});
