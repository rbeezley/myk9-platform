import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { ClubsWaitingSection } from '../ClubsWaitingSection';

const mocks = vi.hoisted(() => ({
  answered: vi.fn(),
  refresh: vi.fn(),
  waitingRefresh: vi.fn(),
}));

vi.mock('@/store/clubStore', () => ({
  useClubStore: (selector: (state: { ensureClubsReady: () => void }) => unknown) =>
    selector({ ensureClubsReady: vi.fn() }),
}));
vi.mock('../useWaitingClubs', () => ({
  useWaitingClubs: () => ({
    rows: [],
    count: 0,
    isPending: false,
    isOffline: false,
    isError: false,
    isFetching: false,
    refresh: mocks.waitingRefresh,
  }),
}));
vi.mock('../useAnsweredClubs', () => ({
  useAnsweredClubs: (enabled: boolean) => mocks.answered(enabled),
}));
vi.mock('@/services/database/club-access-requests', () => ({
  reviewClubAccessRequest: vi.fn(),
}));
vi.mock('@/services/database/clubs', () => ({ setClubAuthorization: vi.fn() }));

const answeredRow = {
  key: 'r1',
  clubName: 'Heartland Dog Club',
  requestedBy: 'Pat Lee · pat@example.com',
  requestedOn: 'Nov 20, 2026',
  answer: 'Declined' as const,
  answeredBy: 'Sam Ng',
  answeredOn: 'Nov 21, 2026',
  note: 'Duplicate of an existing club',
};

function state(overrides: Record<string, unknown> = {}) {
  return {
    rows: [answeredRow],
    isPending: false,
    isOffline: false,
    isError: false,
    isRefreshing: false,
    refresh: mocks.refresh,
    ...overrides,
  };
}

async function openAnswered() {
  await userEvent.click(screen.getByRole('tab', { name: 'Answered' }));
}

describe('ClubsWaitingSection: Answered view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // TanStack Query v5: a disabled query with no data reports isPending true; the hook masks it.
    mocks.answered.mockImplementation((enabled: boolean) =>
      enabled ? state() : state({ rows: [], isPending: false })
    );
  });

  it('starts on Waiting and does not read the answered list', () => {
    render(<ClubsWaitingSection />);

    expect(screen.getByRole('tab', { name: 'Waiting' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('No clubs are waiting for approval.')).toBeInTheDocument();
    expect(mocks.answered).toHaveBeenCalledWith(false);
    expect(mocks.answered).not.toHaveBeenCalledWith(true);
    expect(screen.queryByText('Heartland Dog Club')).not.toBeInTheDocument();
  });

  it('shows an answered row with all five facts and no actions', async () => {
    render(<ClubsWaitingSection />);
    await openAnswered();

    expect(screen.getByText('Heartland Dog Club')).toBeInTheDocument();
    expect(
      screen.getByText(/Requested by Pat Lee · pat@example.com · Nov 20, 2026/)
    ).toBeInTheDocument();
    expect(screen.getByText(/Declined by Sam Ng · Nov 21, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Duplicate of an existing club/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /approve|decline/i })).not.toBeInTheDocument();
  });

  it('says so when nothing has been answered', async () => {
    mocks.answered.mockReturnValue(state({ rows: [] }));
    render(<ClubsWaitingSection />);
    await openAnswered();

    expect(screen.getByText('No club requests have been answered.')).toBeInTheDocument();
  });

  it('says so when it cannot load, with a retry', async () => {
    mocks.answered.mockReturnValue(state({ rows: [], isError: true }));
    render(<ClubsWaitingSection />);
    await openAnswered();

    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.t load the answered club requests/);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('says so when offline', async () => {
    mocks.answered.mockReturnValue(state({ rows: [], isPending: true, isOffline: true }));
    render(<ClubsWaitingSection />);
    await openAnswered();

    expect(screen.getByRole('status')).toHaveTextContent(/You are offline/);
  });

  it('names the Answered view and drops the waiting intro and creator notice', async () => {
    render(<ClubsWaitingSection />, {
      initialRoute: '/admin/onboarding?creator=0b8c1f2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b',
    });
    expect(screen.getByRole('heading', { name: 'Clubs waiting for approval' })).toBeInTheDocument();
    expect(screen.getByText(/A club can build shows but cannot publish/)).toBeInTheDocument();
    expect(screen.getByText(/Showing the clubs from one notification/)).toBeInTheDocument();

    await openAnswered();

    expect(screen.getByRole('heading', { name: 'Answered club requests' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Requests you have already approved or declined. Nothing here can be changed.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/A club can build shows/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Showing the clubs from one notification/)).not.toBeInTheDocument();
  });

  it('Refresh refreshes the answered read in Answered and the waiting read in Waiting', async () => {
    render(<ClubsWaitingSection />);

    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(mocks.waitingRefresh).toHaveBeenCalledTimes(1);
    expect(mocks.refresh).not.toHaveBeenCalled();

    await openAnswered();
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.waitingRefresh).toHaveBeenCalledTimes(1);
  });

  it('Refresh shows the answered fetching state while Answered is open', async () => {
    mocks.answered.mockReturnValue(state({ isRefreshing: true }));
    render(<ClubsWaitingSection />);
    await openAnswered();

    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveAttribute('aria-busy', 'true');
  });

  it('gives each tab a tabpanel that is its own', async () => {
    render(<ClubsWaitingSection />);

    expect(screen.getByRole('tabpanel')).toHaveTextContent('No clubs are waiting for approval.');
    await openAnswered();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Heartland Dog Club');
    expect(screen.getByRole('tab', { name: 'Answered' })).toHaveAttribute('aria-controls');
  });

  it('says it is loading', async () => {
    mocks.answered.mockReturnValue(state({ rows: [], isPending: true }));
    render(<ClubsWaitingSection />);
    await openAnswered();

    expect(screen.getByRole('status')).toHaveTextContent('Loading requests…');
  });

  it('shows an Approved row', async () => {
    mocks.answered.mockReturnValue(
      state({ rows: [{ ...answeredRow, answer: 'Approved', answeredBy: 'Alex Kim' }] })
    );
    render(<ClubsWaitingSection />);
    await openAnswered();

    expect(screen.getByText(/Approved by Alex Kim · Nov 21, 2026/)).toBeInTheDocument();
  });

  it('leaves no dangling separator without an answered date, and no Note line without a note', async () => {
    mocks.answered.mockReturnValue(
      state({ rows: [{ ...answeredRow, answeredOn: '', note: null }] })
    );
    render(<ClubsWaitingSection />);
    await openAnswered();

    const line = screen.getByText(/Declined by Sam Ng/);
    expect(line.textContent?.trim()).toBe('Declined by Sam Ng');
    expect(screen.queryByText(/Note:/)).not.toBeInTheDocument();
  });

  it('shows the fallbacks for a missing email and a deleted reviewer', async () => {
    mocks.answered.mockReturnValue(
      state({
        rows: [
          {
            ...answeredRow,
            requestedBy: 'Pat Lee · No email on file',
            answeredBy: 'Unknown reviewer',
          },
        ],
      })
    );
    render(<ClubsWaitingSection />);
    await openAnswered();

    expect(screen.getByText(/No email on file/)).toBeInTheDocument();
    expect(screen.getByText(/Declined by Unknown reviewer/)).toBeInTheDocument();
  });
});
