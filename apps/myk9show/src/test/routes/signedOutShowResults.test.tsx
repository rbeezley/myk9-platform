import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Outlet, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '@/test/utils/pageRenderWait';
import { PublicRoutes } from '@/routes/publicRoutes';

/**
 * MYK9-2697 (owner, 2026-12-01): a signed-out visitor at `/shows/:id/results` sees the public,
 * anonymised results, not the show's front page. Every other management tab still bounces.
 * Nothing here is mutable module state, so shuffled runs cannot leak between tests.
 */
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: null,
    loading: false,
    rbacLoading: false,
    hasRole: () => false,
    userWithRoles: null,
  }),
}));

vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowsQuery: () => ({ data: [], isLoading: false }),
  useShowQuery: () => ({
    data: null,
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
        <div data-testid="location">{location.pathname}</div>
        <Outlet />
      </div>
    );
  },
}));

vi.mock('@/components/results/ShowResultsTab', () => ({
  ShowResultsTab: ({ showId }: { showId: string }) => (
    <div data-testid="public-results">{showId}</div>
  ),
}));

vi.mock('@/pages/secretary/ShowResultsSection', () => ({
  default: () => <div data-testid="secretary-results" />,
}));
vi.mock('@/pages/secretary/EntryManagementPage', () => ({
  default: () => <div data-testid="secretary-entries" />,
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>{PublicRoutes()}</Routes>
    </MemoryRouter>
  );
}

describe('signed-out show results route', () => {
  it('renders the public results view and does not redirect to the front page', async () => {
    renderAt('/shows/show-1/results');
    expect(await screen.findByTestId('public-results')).toHaveTextContent('show-1');
    expect(screen.getByTestId('location')).toHaveTextContent('/shows/show-1/results');
    expect(screen.queryByTestId('secretary-results')).toBeNull();
  });

  it('still sends a signed-out visitor from another management tab to the front page', async () => {
    renderAt('/shows/show-1/entries');
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(/^\/shows\/show-1$/)
    );
    expect(screen.queryByTestId('secretary-entries')).toBeNull();
  });
});
