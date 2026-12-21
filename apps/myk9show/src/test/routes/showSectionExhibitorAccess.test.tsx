import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Outlet, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicRoutes } from '@/routes/publicRoutes';
import { ScopeType, UserRole } from '@/types/auth-types';

/**
 * MYK9-3254: Needs Attention, Results and Reports are manager sections. A
 * signed-in viewer with no management scope who opens one by URL is sent to the
 * show home (`/shows/:id`), and the section body (its counts and secretary
 * actions) never mounts. Run through the production route tree.
 */
const mockAuth = vi.hoisted(() => ({
  user: { id: 'user-1' } as object | null,
  loading: false,
  rbacLoading: false,
  hasRole: (role: string): boolean => role === 'secretary',
  userWithRoles: { scopes: [] } as object | null,
}));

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

vi.mock('@/pages/ShowDetailsPage', () => ({
  default: function MockShowDetailsPage() {
    const location = useLocation();
    return (
      <div>
        <div data-testid="show-location">{location.pathname}</div>
        <Outlet />
      </div>
    );
  },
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

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>{PublicRoutes()}</Routes>
    </MemoryRouter>
  );
}

describe('manager-only show sections for a viewer without management scope (MYK9-3254)', () => {
  beforeEach(() => {
    mockAuth.userWithRoles = { scopes: [] };
  });

  it.each(['attention', 'results', 'reports'])(
    'sends an exhibitor at /shows/show-1/%s to the show home and mounts no section body',
    async section => {
      renderAt(`/shows/show-1/${section}`);

      await waitFor(() =>
        expect(screen.getByTestId('show-location').textContent).toBe('/shows/show-1')
      );
      expect(screen.queryByTestId(`section-${section}`)).toBeNull();
    }
  );

  it.each(['attention', 'results', 'reports'])(
    'positive control: a secretary of the owning club reaches /shows/show-1/%s',
    async section => {
      mockAuth.userWithRoles = {
        scopes: [{ scopeType: ScopeType.CLUB, scopeId: 'club-a', roleId: UserRole.SECRETARY }],
      };
      renderAt(`/shows/show-1/${section}`);

      expect(await screen.findByTestId(`section-${section}`)).toBeInTheDocument();
      expect(screen.getByTestId('show-location').textContent).toBe(`/shows/show-1/${section}`);
    }
  );
});
