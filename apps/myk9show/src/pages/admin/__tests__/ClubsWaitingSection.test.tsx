import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ClubsWaitingSection } from '../ClubsWaitingSection';
import { notifications } from '@/lib/notifications';

const mocks = vi.hoisted(() => ({
  clubs: vi.fn(),
  requests: vi.fn(),
  review: vi.fn(),
  authorize: vi.fn(),
  ensureClubsReady: vi.fn(),
}));

vi.mock('@/store/clubStore', () => ({
  useClubStore: (
    selector: (state: { ensureClubsReady: typeof mocks.ensureClubsReady }) => unknown
  ) => selector({ ensureClubsReady: mocks.ensureClubsReady }),
}));
vi.mock('@/hooks/queries/useClubsDatabase', () => ({
  useClubsAwaitingAuthorizationQuery: () => mocks.clubs(),
  clubQueryKeys: {
    lists: () => ['clubs', 'list'],
    awaitingAuthorization: () => ['clubs', 'list', 'awaiting-authorization'],
  },
}));
vi.mock('@/hooks/queries/useClubRegistryNumbers', () => ({
  // Like TanStack Query v5: with no club id the query is disabled, and a disabled query
  // with no data reports pending.
  useClubRegistryNumbers: (clubId?: string) =>
    clubId
      ? { data: { AKC: '777' }, isError: false, isPending: false }
      : { data: undefined, isError: false, isPending: true },
}));
vi.mock('@/services/database/club-access-requests', () => ({
  getAnsweredClubAccessRequests: vi.fn().mockResolvedValue([]),
  getPendingClubAccessRequests: mocks.requests,
  getDeclinedRequestClubIds: vi.fn().mockResolvedValue([]),
  reviewClubAccessRequest: mocks.review,
}));
vi.mock('@/services/database/clubs', () => ({ setClubAuthorization: mocks.authorize }));
vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowsByClubQuery: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/lib/notifications', () => ({
  notifications: { success: vi.fn(), error: vi.fn() },
}));

const refetch = vi.fn();
const waitingClubs = [
  { id: 'club-1', name: 'Heartland Dog Club', createdAt: '2026-09-19T12:00:00Z' },
  { id: 'club-9', name: 'Hand Made Club', createdAt: '2026-09-25T12:00:00Z' },
];
const request = {
  id: 'req-1',
  requesterPersonId: 'person-1',
  requesterName: 'Liz Beezley',
  requesterEmail: 'liz@example.com',
  requestedClubName: 'Heartland Dog Club',
  requestedClubWebsite: null,
  requestNote: 'We are setting up our first show.',
  clubNumbers: { AKC: '4521' },
  status: 'pending' as const,
  approvedClubId: null,
  createdClubId: 'club-1',
  createdAt: '2026-09-19T12:00:00Z',
  reviewNote: null,
};

describe('ClubsWaitingSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.clubs.mockReturnValue({
      data: waitingClubs,
      isPending: false,
      isError: false,
      isFetching: false,
      refetch,
    });
    mocks.requests.mockResolvedValue([request]);
    mocks.review.mockResolvedValue('club-1');
    mocks.authorize.mockResolvedValue(undefined);
    mocks.ensureClubsReady.mockResolvedValue({ status: 'fresh', clubs: [] });
    refetch.mockResolvedValue({});
  });

  it('shows a club with a pending request once, with who asked, the note and its number', async () => {
    render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });

    expect(await screen.findByText('We are setting up our first show.')).toBeInTheDocument();
    expect(screen.getAllByText('Heartland Dog Club')).toHaveLength(1);
    expect(screen.getByText(/Liz Beezley/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'liz@example.com' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^mailto:liz@example\.com\?subject=/)
    );
    expect(screen.getByText('Club numbers: AKC #4521')).toBeInTheDocument();
  });

  it('says to reconnect, not "Loading clubs", when offline with nothing cached', async () => {
    mocks.clubs.mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      isFetching: false,
      fetchStatus: 'paused',
      refetch,
    });
    render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });

    expect(
      await screen.findByText(
        'You are offline. Connect to the internet to see the clubs waiting for approval.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText('Loading clubs…')).not.toBeInTheDocument();
  });

  it('offers only Decline for a club that was deleted, with the reason', async () => {
    mocks.clubs.mockReturnValue({
      data: [],
      isPending: false,
      isError: false,
      isFetching: false,
      refetch,
    });
    mocks.requests.mockResolvedValue([
      { ...request, createdClub: { deletedAt: '2026-11-01T00:00:00Z', numbers: {} } },
    ]);
    const { user } = render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });

    expect(
      await screen.findByText('This club was deleted, so the request can only be declined.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Approve / })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open the club' })).not.toBeInTheDocument();
    expect(screen.getByText('Club numbers: AKC #4521')).toBeInTheDocument();
    expect(screen.queryByText('Loading club numbers…')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Decline Heartland Dog Club' }));
    expect(await screen.findByText('Decline Heartland Dog Club?')).toBeInTheDocument();
    expect(screen.queryByText('Also delete this club')).not.toBeInTheDocument();
  });

  it("prints the club's current number, not the request's old copy", async () => {
    mocks.requests.mockResolvedValue([
      { ...request, createdClub: { deletedAt: null, numbers: { AKC: '9999' } } },
    ]);
    render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });

    expect(await screen.findByText('Club numbers: AKC #9999')).toBeInTheDocument();
    expect(screen.queryByText('Club numbers: AKC #4521')).not.toBeInTheDocument();
  });

  it('says no number on file when the club has none, never loading, though the request had one', async () => {
    mocks.requests.mockResolvedValue([
      { ...request, createdClub: { deletedAt: null, numbers: {} } },
    ]);
    render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });

    expect(await screen.findByText('No club number on file')).toBeInTheDocument();
    expect(screen.queryByText('Loading club numbers…')).not.toBeInTheDocument();
    expect(screen.queryByText('Club numbers: AKC #4521')).not.toBeInTheDocument();
  });

  it('says nothing is waiting when a creator-filtered list is empty, never that all were approved', async () => {
    mocks.clubs.mockReturnValue({
      data: [],
      isPending: false,
      isError: false,
      isFetching: false,
      refetch,
    });
    mocks.requests.mockResolvedValue([]);
    render(<ClubsWaitingSection />, {
      initialRoute: '/admin/onboarding?creator=11111111-1111-4111-8111-111111111111',
    });

    expect(await screen.findByText('No clubs are waiting for approval.')).toBeInTheDocument();
    expect(screen.queryByText(/have all been approved/)).not.toBeInTheDocument();
  });

  it('still lists a waiting club that has no request, and offers no Decline for it', async () => {
    render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });

    expect(await screen.findByText('Hand Made Club')).toBeInTheDocument();
    expect(screen.getByText('Club numbers: AKC #777')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve Hand Made Club' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Decline Hand Made Club' })
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Approve / })).toHaveLength(2);
  });

  it('approves a club with a request through the one review path', async () => {
    const { user } = render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });
    await user.click(await screen.findByRole('button', { name: 'Approve Heartland Dog Club' }));

    await waitFor(() =>
      expect(mocks.review).toHaveBeenCalledWith({
        requestId: 'req-1',
        decision: 'approved',
        reviewNote: null,
      })
    );
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(notifications.success).toHaveBeenCalledWith('Club approved');
    await waitFor(() => expect(mocks.ensureClubsReady).toHaveBeenCalled());
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it('approves a club with no request by authorizing it', async () => {
    const { user } = render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });
    await user.click(await screen.findByRole('button', { name: 'Approve Hand Made Club' }));

    await waitFor(() => expect(mocks.authorize).toHaveBeenCalledWith('club-9', true));
    expect(mocks.review).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.ensureClubsReady).toHaveBeenCalled());
    expect(notifications.error).not.toHaveBeenCalled();
  });

  it('sends the optional review note with an approval', async () => {
    const { user } = render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });
    await user.type(await screen.findByLabelText('Review note'), 'Welcome aboard');
    await user.click(screen.getByRole('button', { name: 'Approve Heartland Dog Club' }));

    await waitFor(() =>
      expect(mocks.review).toHaveBeenCalledWith(
        expect.objectContaining({ decision: 'approved', reviewNote: 'Welcome aboard' })
      )
    );
  });

  it('does not claim how a club without a pending request was created', async () => {
    render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });

    expect(await screen.findByText(/No access request is pending/)).toBeInTheDocument();
    expect(screen.queryByText(/without an access request/)).not.toBeInTheDocument();
  });

  it('declines through one confirmation, sending deleteClub only because the box is ticked', async () => {
    const { user } = render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });
    await user.click(await screen.findByRole('button', { name: 'Decline Heartland Dog Club' }));
    expect(mocks.review).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'Also delete this club' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Decline' }));

    await waitFor(() =>
      expect(mocks.review).toHaveBeenCalledWith({
        requestId: 'req-1',
        decision: 'denied',
        reviewNote: null,
        deleteClub: true,
      })
    );
  });

  it('sends no deleteClub when the box is unticked', async () => {
    const { user } = render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });
    await user.click(await screen.findByRole('button', { name: 'Decline Heartland Dog Club' }));
    await user.click(screen.getByRole('checkbox', { name: 'Also delete this club' }));
    await user.click(screen.getByRole('button', { name: 'Decline' }));

    await waitFor(() =>
      expect(mocks.review).toHaveBeenCalledWith({
        requestId: 'req-1',
        decision: 'denied',
        reviewNote: null,
      })
    );
  });

  it('says in plain words when the network fails, never the raw error', async () => {
    mocks.review.mockRejectedValue(new TypeError('Failed to fetch'));
    const { user } = render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });
    await user.click(await screen.findByRole('button', { name: 'Approve Heartland Dog Club' }));

    await waitFor(() => expect(notifications.error).toHaveBeenCalledTimes(1));
    const message = vi.mocked(notifications.error).mock.calls[0]?.[0] as string;
    expect(message).toContain('We could not reach myK9Show.');
    expect(message).not.toMatch(/TypeError|Failed to fetch/);
  });

  it('says nothing was approved when the password step is cancelled, never the raw code', async () => {
    mocks.authorize.mockRejectedValue({ code: 'MKAUT', message: 'recent sign-in required' });
    const { user } = render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });
    await user.click(await screen.findByRole('button', { name: 'Approve Hand Made Club' }));

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(
        'Nothing was approved. Confirm your password to continue.'
      )
    );
  });

  it('says no clubs are waiting when both reads are empty', async () => {
    mocks.clubs.mockReturnValue({
      data: [],
      isPending: false,
      isError: false,
      isFetching: false,
      refetch,
    });
    mocks.requests.mockResolvedValue([]);
    render(<ClubsWaitingSection />, { initialRoute: '/admin/onboarding' });

    expect(await screen.findByText('No clubs are waiting for approval.')).toBeInTheDocument();
  });
});
