import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { act, screen, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient, render } from '@/test/utils/testUtils';
import { PUBLIC_CLUB_DETAIL_QUERY_KEY } from '@/hooks/useClubDetailData';
import type { Club } from '@/types/club-types';
import ClubDetailPage from '../ClubDetailPage';
import { DetailCrumbContext } from '@/components/layout/DetailStateHeader';

const state = vi.hoisted(() => ({
  clubs: [] as Club[],
  clubReadiness: 'loading' as 'loading' | 'fresh' | 'offline' | 'unavailable',
  ensureClubsReady: vi.fn(() => Promise.resolve({ status: 'fresh', clubs: [] })),
  // Counts every read of the replica's club list, so a test can prove a
  // signed-out viewer never consults it.
  replicaReads: 0,
}));

const auth = vi.hoisted(() => ({
  value: {
    user: { id: 'user-1', is_anonymous: false },
    userWithRoles: { roles: ['secretary'] },
    loading: false,
  } as {
    user: { id: string; is_anonymous?: boolean } | null;
    userWithRoles: { roles: string[] } | null;
    loading: boolean;
  },
}));

const getPublicClubById = vi.hoisted(() => vi.fn());

vi.mock('@/store/clubStore', () => ({
  useClubStore: (selector: (value: Record<string, unknown>) => unknown) =>
    selector({
      clubReadiness: state.clubReadiness,
      ensureClubsReady: state.ensureClubsReady,
      get clubs() {
        state.replicaReads += 1;
        return state.clubs;
      },
    }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => auth.value,
}));

vi.mock('@/services/database/clubs', () => ({
  getPublicClubById,
}));

vi.mock('@/components/clubs/ClubDetails', () => ({
  ClubDetails: ({ selectedClub }: { selectedClub: Club | null }) => (
    <div data-testid="club-details">{selectedClub?.name ?? 'no club'}</div>
  ),
}));

vi.mock('@/components/common/SkeletonLoaders', () => ({
  DetailPageSkeleton: () => <div data-testid="detail-skeleton">Loading...</div>,
}));

const club: Club = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Heartland Club',
  email: '',
  phone: '',
  website: undefined,
  description: '',
  address: { street: '', city: 'Tulsa', state: 'OK', zipCode: '', country: 'US' },
  logo: '',
  coverImage: '',
  accentColor: '',
  upcomingShows: [],
  pastShows: [],
};

const CLEARANCE = 'pt-[calc(var(--app-header-height,3rem)+var(--app-shell-page-gap,1.5rem))]';

function renderPage(path: string, queryClient = createTestQueryClient()) {
  return render(
    <Routes>
      <Route path="/clubs/:id" element={<ClubDetailPage />} />
      <Route path="/clubs" element={<div data-testid="clubs-list" />} />
    </Routes>,
    { initialRoute: path, queryClient }
  );
}

beforeEach(() => {
  state.clubs = [];
  state.clubReadiness = 'loading';
  state.ensureClubsReady.mockClear();
  state.replicaReads = 0;
  getPublicClubById.mockReset();
  auth.value = {
    user: { id: 'user-1', is_anonymous: false },
    userWithRoles: { roles: ['secretary'] },
    loading: false,
  };
});

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('ClubDetailPage signed-in readiness outcomes', () => {
  it('renders the replica club and passes its requested ID to readiness', () => {
    state.clubs = [club];
    state.clubReadiness = 'fresh';

    renderPage('/clubs/11111111-1111-4111-8111-111111111111');

    expect(screen.getByTestId('club-details')).toHaveTextContent('Heartland Club');
    expect(state.ensureClubsReady).toHaveBeenCalledWith({
      requestedClubId: '11111111-1111-4111-8111-111111111111',
    });
    expect(getPublicClubById).not.toHaveBeenCalled();
  });

  it('waits in loading when the requested ID is absent from stale cache', () => {
    state.clubs = [{ ...club, id: 'other-club', name: 'Other Club' }];

    renderPage('/clubs/11111111-1111-4111-8111-111111111111');

    expect(screen.queryByTestId('club-details')).not.toBeInTheDocument();
    expect(state.ensureClubsReady).toHaveBeenCalledWith({
      requestedClubId: '11111111-1111-4111-8111-111111111111',
    });
  });

  it('renders an in-page not-found outcome after a fresh sync and an empty server read', async () => {
    state.clubReadiness = 'fresh';
    getPublicClubById.mockResolvedValue(null);

    renderPage('/clubs/22222222-2222-4222-8222-222222222222');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Club Not Found' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('app-shell-page')).toBeInTheDocument();
  });

  it('not-found goes back to the clubs list through the shared state', async () => {
    state.clubReadiness = 'fresh';
    getPublicClubById.mockResolvedValue(null);

    const { user } = renderPage('/clubs/22222222-2222-4222-8222-222222222222');
    await user.click(await screen.findByRole('button', { name: 'Back to Clubs' }));

    expect(screen.getByTestId('clubs-list')).toBeInTheDocument();
  });

  it('renders retryable unavailable copy without exposing internal failure details', async () => {
    state.clubReadiness = 'unavailable';

    const { user } = renderPage('/clubs/22222222-2222-4222-8222-222222222222');

    expect(
      screen.getByRole('heading', { name: 'Club details are unavailable' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/supabase|timeout|secret/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.ensureClubsReady).toHaveBeenCalledWith({
      requestedClubId: '22222222-2222-4222-8222-222222222222',
      force: true,
    });
  });
});

// MYK9-747: the clubs replica is shared across sign-in states on one device,
// so a signed-out club page reads the server only.
describe('ClubDetailPage signed-out viewer (MYK9-747)', () => {
  beforeEach(() => {
    auth.value = { user: null, userWithRoles: null, loading: false };
  });

  it('renders not-found for a revoked club cached in the replica, without reading the replica', async () => {
    state.clubs = [
      {
        ...club,
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Revoked Club',
        authorizedAt: null,
      },
    ];
    state.clubReadiness = 'fresh';
    // clubs_select hides the revoked club from anon: no row.
    getPublicClubById.mockResolvedValue(null);

    renderPage('/clubs/33333333-3333-4333-8333-333333333333');

    expect(await screen.findByRole('heading', { name: 'Club Not Found' })).toBeInTheDocument();
    expect(screen.queryByTestId('club-details')).not.toBeInTheDocument();
    expect(getPublicClubById).toHaveBeenCalledWith('33333333-3333-4333-8333-333333333333');
    expect(state.replicaReads).toBe(0);
    expect(state.ensureClubsReady).not.toHaveBeenCalled();
  });

  it("renders the server's club row", async () => {
    getPublicClubById.mockResolvedValue({ ...club, name: 'Server Heartland' });

    renderPage('/clubs/11111111-1111-4111-8111-111111111111');

    expect(await screen.findByTestId('club-details')).toHaveTextContent('Server Heartland');
    expect(state.replicaReads).toBe(0);
  });

  // Codex P1: a cached earlier read is not an authoritative answer.
  it('does not render a cached club from an earlier visit until the mount refetch resolves', async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(
      [...PUBLIC_CLUB_DETAIL_QUERY_KEY, '11111111-1111-4111-8111-111111111111', 'signed-out'],
      {
        ...club,
        name: 'Cached Before Revocation',
      }
    );
    let resolveFresh: (value: Club | null) => void = () => {};
    getPublicClubById.mockReturnValue(
      new Promise<Club | null>(resolve => {
        resolveFresh = resolve;
      })
    );

    renderPage('/clubs/11111111-1111-4111-8111-111111111111', queryClient);

    expect(screen.getByTestId('detail-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('club-details')).not.toBeInTheDocument();
    expect(getPublicClubById).toHaveBeenCalledTimes(1);

    // Revoked since the earlier visit: the server now returns no row.
    await act(async () => resolveFresh(null));

    expect(await screen.findByRole('heading', { name: 'Club Not Found' })).toBeInTheDocument();
    expect(screen.queryByText('Cached Before Revocation')).not.toBeInTheDocument();
  });

  it('switches to the offline state when the connection drops after a successful read', async () => {
    getPublicClubById.mockResolvedValue(club);

    renderPage('/clubs/11111111-1111-4111-8111-111111111111');
    expect(await screen.findByTestId('club-details')).toHaveTextContent('Heartland Club');

    act(() => onlineManager.setOnline(false));

    expect(screen.getByText("You're offline")).toBeInTheDocument();
    expect(screen.queryByTestId('club-details')).not.toBeInTheDocument();
  });

  it('renders the offline state, not not-found, with no connection', () => {
    onlineManager.setOnline(false);
    state.clubs = [club];

    renderPage('/clubs/11111111-1111-4111-8111-111111111111');

    expect(screen.getByText("You're offline")).toBeInTheDocument();
    expect(screen.getByText('Connect to the internet to see this club.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Club Not Found' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('club-details')).not.toBeInTheDocument();
    expect(getPublicClubById).not.toHaveBeenCalled();
    expect(state.replicaReads).toBe(0);
  });

  it('renders loading, not not-found, while the read is pending', () => {
    getPublicClubById.mockReturnValue(new Promise(() => {}));

    renderPage('/clubs/11111111-1111-4111-8111-111111111111');

    expect(screen.getByTestId('detail-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Club Not Found' })).not.toBeInTheDocument();
  });

  it('renders the unavailable state, not not-found, when the read fails, and retries the server', async () => {
    getPublicClubById.mockRejectedValueOnce(new Error('network')).mockResolvedValue(club);

    const { user } = renderPage('/clubs/11111111-1111-4111-8111-111111111111');

    expect(
      await screen.findByRole('heading', { name: 'Club details are unavailable' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/saved club information/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('club-details')).toHaveTextContent('Heartland Club');
    expect(state.ensureClubsReady).not.toHaveBeenCalled();
  });
});

describe('ClubDetailPage states that are not ready keep the page heading and trail (MYK9-1267)', () => {
  it('loading: exactly one sr-only h1 and no second trail over the skeleton', () => {
    render(
      <DetailCrumbContext.Provider value={{ label: 'Clubs', href: '/clubs' }}>
        <Routes>
          <Route path="/clubs/:id" element={<ClubDetailPage />} />
        </Routes>
      </DetailCrumbContext.Provider>,
      { initialRoute: '/clubs/11111111-1111-4111-8111-111111111111' }
    );
    expect(screen.getByTestId('detail-skeleton')).toBeInTheDocument();
    // The skeleton paints its own placeholder trail, so no second, real one is stacked on it.
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
    const [h1] = screen.getAllByRole('heading', { level: 1 });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(h1).toHaveTextContent('Clubs');
    expect(h1).toHaveClass('sr-only');
  });

  const renderInRoute = (path: string) =>
    render(
      <DetailCrumbContext.Provider value={{ label: 'Clubs', href: '/clubs' }}>
        <Routes>
          <Route path="/clubs/:id" element={<ClubDetailPage />} />
        </Routes>
      </DetailCrumbContext.Provider>,
      { initialRoute: path, queryClient: createTestQueryClient() }
    );

  it("not found: the state's own h1 is the only one, with the trail", async () => {
    state.clubReadiness = 'fresh';
    getPublicClubById.mockResolvedValue(null);
    renderInRoute('/clubs/22222222-2222-4222-8222-222222222222');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Club Not Found' })
    ).toBeInTheDocument();
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByText('Clubs')).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it("unavailable: the state's own h1 is the only one, with the trail", () => {
    state.clubReadiness = 'unavailable';
    renderInRoute('/clubs/11111111-1111-4111-8111-111111111111');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Club details are unavailable' })
    ).toBeInTheDocument();
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByText('Clubs')).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('offline: the trail plus the sr-only h1, since the offline state paints none', () => {
    auth.value = { user: null, userWithRoles: null, loading: false };
    onlineManager.setOnline(false);
    state.clubs = [club];
    renderInRoute('/clubs/11111111-1111-4111-8111-111111111111');
    expect(screen.getByText("You're offline")).toBeInTheDocument();
    const [h1] = screen.getAllByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent('Clubs');
    expect(h1).toHaveClass('sr-only');
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByText('Clubs')).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});

// MYK9-3586: signed out there is no app shell to clear the fixed header.
describe('ClubDetailPage clears the fixed header', () => {
  const path = '/clubs/11111111-1111-4111-8111-111111111111';
  const signOut = () => {
    auth.value = { user: null, userWithRoles: null, loading: false };
  };

  it.each([
    ['loading', () => getPublicClubById.mockReturnValue(new Promise(() => {})), /Loading/],
    ['unavailable', () => getPublicClubById.mockRejectedValue(new Error('x')), /unavailable/],
    ['not found', () => getPublicClubById.mockResolvedValue(null), 'Club Not Found'],
    ['offline', () => onlineManager.setOnline(false), "You're offline"],
  ])('in the signed-out %s state', async (_state, arrange, text) => {
    signOut();
    arrange();

    renderPage(path);

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByTestId('app-shell-page')).toHaveClass(CLEARANCE);
  });

  it('leaves the signed-in loading state as it was', () => {
    renderPage(path);

    expect(screen.getByTestId('detail-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('app-shell-page')).not.toBeInTheDocument();
  });
});
