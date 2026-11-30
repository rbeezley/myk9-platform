import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { ClubsWaitingSection } from '../ClubsWaitingSection';

const mocks = vi.hoisted(() => ({ answered: vi.fn(), refresh: vi.fn() }));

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
    refresh: vi.fn(),
  }),
}));
vi.mock('../useAnsweredClubs', () => ({ useAnsweredClubs: () => mocks.answered() }));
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
    mocks.answered.mockReturnValue(state());
  });

  it('starts on Waiting and does not read the answered list', () => {
    render(<ClubsWaitingSection />);

    expect(screen.getByRole('tab', { name: 'Waiting' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('No clubs are waiting for approval.')).toBeInTheDocument();
    expect(mocks.answered).not.toHaveBeenCalled();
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
});
