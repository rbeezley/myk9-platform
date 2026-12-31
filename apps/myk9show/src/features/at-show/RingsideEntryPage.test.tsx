import '@/test/utils/pageRenderWait';
/**
 * Tests for RingsideEntryPage — the bare `/at-show` routing logic: anon → sign
 * in, auth loading / show resolving → spinners, one live show → auto-jump,
 * several or none → RingsideHome, and the passcode escape hatch.
 */

import { MemoryRouter, Routes, Route, useParams } from 'react-router-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import RingsideEntryPage from './RingsideEntryPage';
import { clearHandedOffPasscode, stashPasscodeForSignOut } from '@/pages/passcodeHandoff';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { useRingsideEntryShows } from './useRingsideEntryShows';

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('./useRingsideEntryShows', () => ({ useRingsideEntryShows: vi.fn() }));
vi.mock('@/pages/SmartSignInPage', () => ({
  default: ({ passcodeOnly }: { passcodeOnly?: boolean }) => (
    <div>
      {passcodeOnly ? 'CODE ENTRY STUB' : 'SIGN IN STUB'}
      <input aria-label="typed code" />
    </div>
  ),
}));

const mockAuth = vi.mocked(useAuthContext);
const mockShows = vi.mocked(useRingsideEntryShows);
let mockRoles: UserRole[] = [];

function RingMarker() {
  const { showId } = useParams<{ showId: string }>();
  return <div>IN THE RING: {showId}</div>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/at-show']}>
      <Routes>
        <Route path="/at-show" element={<RingsideEntryPage />} />
        <Route path="/at-show/:showId" element={<RingMarker />} />
      </Routes>
    </MemoryRouter>
  );
}

const NO_SHOWS = {
  liveShows: [],
  upcomingShows: [],
  isLoading: false,
  identity: { problem: null, retrying: false, retry: undefined },
};

beforeEach(() => {
  clearHandedOffPasscode();
  mockAuth.mockReset();
  mockShows.mockReset();
  mockRoles = [];
  // Default: signed-in user, nothing resolving.
  mockAuth.mockReturnValue({
    user: { id: 'u1' },
    loading: false,
    hasRole: (role: UserRole) => mockRoles.includes(role),
  } as never);
  mockShows.mockReturnValue(NO_SHOWS);
});

describe('RingsideEntryPage', () => {
  it('renders code entry for a signed-out visitor (MYK9-3704)', () => {
    mockAuth.mockReturnValue({ user: null, loading: false } as never);
    renderPage();
    expect(screen.getByText('CODE ENTRY STUB')).toBeInTheDocument();
  });

  it('opens code entry for a signed-in account that scanned a code (MYK9-3705)', () => {
    stashPasscodeForSignOut('j4x8p');
    renderPage();
    expect(screen.getByText('CODE ENTRY STUB')).toBeInTheDocument();
  });

  // Joining mints an anonymous session before the code is checked. Unmounting
  // then lost the typed code and the reason a wrong one was refused.
  it('keeps code entry mounted while a signed-out helper is being joined', () => {
    mockAuth.mockReturnValue({ user: null, loading: false } as never);
    const tree = () => (
      <MemoryRouter initialEntries={['/at-show']}>
        <RingsideEntryPage />
      </MemoryRouter>
    );
    const { rerender } = render(tree());
    fireEvent.change(screen.getByLabelText('typed code'), { target: { value: 'j9f3b' } });

    mockAuth.mockReturnValue({ user: null, loading: true } as never);
    rerender(tree());
    mockAuth.mockReturnValue({
      user: { id: 'anon-1', is_anonymous: true },
      loading: false,
      hasRole: () => false,
    } as never);
    rerender(tree());

    expect(screen.getByLabelText('typed code')).toHaveValue('j9f3b');
  });

  it('shows a spinner while auth is still loading', () => {
    mockAuth.mockReturnValue({ user: null, loading: true } as never);
    renderPage();
    expect(screen.getByRole('status', { name: 'Loading ringside…' })).toBeInTheDocument();
  });

  it("shows a spinner while the user's shows are resolving", () => {
    mockShows.mockReturnValue({ ...NO_SHOWS, isLoading: true });
    renderPage();
    expect(screen.getByRole('status', { name: 'Finding your show…' })).toBeInTheDocument();
  });

  it('auto-jumps into the ring when exactly one show is live', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [{ showId: 'show-9', showName: 'Heartland', phase: 'live' }],
      upcomingShows: [],
      isLoading: false,
    });
    renderPage();
    expect(screen.getByText('IN THE RING: show-9')).toBeInTheDocument();
  });

  // MYK9-1086 (owner): with Heartland live today and Darboshes tomorrow, the
  // button jumped into Heartland and Darboshes was unreachable.
  it('shows the chooser instead of jumping when another show is also coming up', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [{ showId: 'show-9', showName: 'Heartland', phase: 'live' }],
      upcomingShows: [{ showId: 'show-10', showName: 'Darboshes', phase: 'upcoming' }],
      isLoading: false,
    });
    renderPage();
    expect(screen.queryByText('IN THE RING: show-9')).not.toBeInTheDocument();
    expect(screen.getByText('Heartland')).toBeInTheDocument();
    expect(screen.getByText('Darboshes')).toBeInTheDocument();
  });

  it.each([
    UserRole.SITE_ADMIN,
    UserRole.SECRETARY,
    UserRole.CLUB_ADMIN,
    UserRole.CHAIRMAN,
    UserRole.JUDGE,
    UserRole.STEWARD,
  ])('lets a signed-in %s verify one upcoming show without a passcode', role => {
    mockRoles = [role];
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [],
      upcomingShows: [{ showId: 'show-9', showName: 'Heartland', phase: 'upcoming' }],
      isLoading: false,
    });

    renderPage();

    expect(screen.getByText('IN THE RING: show-9')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /enter a show passcode/i })
    ).not.toBeInTheDocument();
  });

  it('keeps an exhibitor on the pre-show landing with the passcode option', () => {
    mockRoles = [UserRole.EXHIBITOR];
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [],
      upcomingShows: [{ showId: 'show-9', showName: 'Heartland', phase: 'upcoming' }],
      isLoading: false,
    });

    renderPage();

    expect(screen.getByText('Heartland')).toBeInTheDocument();
    expect(screen.queryByText('IN THE RING: show-9')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /enter a show passcode/i })).toBeInTheDocument();
  });

  it('renders the chooser (not a jump) when several shows are live', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [
        { showId: 'a', showName: 'Alpha', phase: 'live' },
        { showId: 'b', showName: 'Bravo', phase: 'live' },
      ],
      upcomingShows: [],
      isLoading: false,
    });
    renderPage();
    expect(screen.getByText('Live now')).toBeInTheDocument();
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Bravo')).toBeInTheDocument();
    expect(screen.queryByText(/IN THE RING/)).not.toBeInTheDocument();
  });

  // The empty state must not read as a login wall: the user is already signed
  // in, and the passcode button below it is an opt-in path for working a show,
  // not a credential they are being asked for.
  it('renders the empty home when nothing is live or upcoming', () => {
    renderPage();
    expect(screen.getByText("You're signed in — nothing is running yet.")).toBeInTheDocument();
    expect(screen.getByText(/there is nothing to sign in to/i)).toBeInTheDocument();
  });

  it('explains who the passcode is for on the empty home', () => {
    renderPage();
    expect(screen.getByText('For staff working another show.')).toBeInTheDocument();
  });

  it('marks live rows with LIVE text and leaves upcoming rows neutral, with place and dates', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [
        {
          showId: 'a',
          showName: 'Spring Scent Work Trial',
          phase: 'live',
          venueName: 'Expo Square',
          city: 'Tulsa',
          state: 'OK',
        },
      ],
      upcomingShows: [
        {
          showId: 'b',
          showName: 'Summer Classic',
          phase: 'upcoming',
          city: 'Topeka',
          state: 'KS',
          startDate: '2027-06-14',
          endDate: '2027-06-15',
        },
      ],
      isLoading: false,
    });
    renderPage();
    expect(screen.getByText('Select your show')).toBeInTheDocument();
    const live = screen.getByRole('link', { name: /Spring Scent Work Trial/ });
    expect(live).toHaveTextContent('Live');
    expect(live).toHaveTextContent('Tulsa, OK · Expo Square');
    expect(live).toHaveClass('bg-success/10');
    const upcoming = screen.getByRole('link', { name: /Summer Classic/ });
    expect(upcoming).toHaveTextContent('June 14–15 · Topeka, KS');
    expect(upcoming).not.toHaveTextContent('Live');
    expect(upcoming).not.toHaveClass('bg-success/10');
    expect(screen.queryByText('Happening today')).not.toBeInTheDocument();
  });

  it('reveals the passcode flow from the home', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /enter a show passcode/i }));
    expect(screen.getByText('CODE ENTRY STUB')).toBeInTheDocument();
  });

  // MYK9-3609: with no person record to read for, say so instead of loading forever.
  it('explains a failed person lookup, with Try again and the passcode still reachable', () => {
    const retry = vi.fn();
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      identity: { problem: 'failed', retrying: false, retry },
    });
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "We couldn't check your entries and assignments"
    );
    // The empty state must not claim there is nothing when the lookup never answered.
    expect(screen.queryByText(/nothing is running yet/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/there is nothing to sign in to/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /enter a show passcode/i }));
    expect(screen.getByText('CODE ENTRY STUB')).toBeInTheDocument();
  });

  it('offers no Try again offline', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      identity: { problem: 'failed', retrying: false, retry: undefined },
    });
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent("You're offline");
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('says when the account has no person record', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      identity: { problem: 'missing', retrying: false, retry: vi.fn() },
    });
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('No person record for this account');
    expect(screen.getByRole('button', { name: /enter a show passcode/i })).toBeInTheDocument();
  });

  // A failed lookup leaves the list partial, so jumping would hide shows (MYK9-1086).
  it('lists the one known live show instead of jumping when the lookup failed', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [{ showId: 'show-9', showName: 'Heartland', phase: 'live' }],
      identity: { problem: 'failed', retrying: false, retry: vi.fn() },
    });
    renderPage();
    expect(screen.queryByText('IN THE RING: show-9')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Heartland/ })).toBeInTheDocument();
  });

  // No person record means no entries or assignments exist to be missing.
  it('still jumps into the one live show when there is no person record', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [{ showId: 'show-9', showName: 'Heartland', phase: 'live' }],
      identity: { problem: 'missing', retrying: false, retry: vi.fn() },
    });
    renderPage();
    expect(screen.getByText('IN THE RING: show-9')).toBeInTheDocument();
  });

  // A passcode session is anonymous and never has a person record; that is not a fault.
  it.each(['missing', 'failed'] as const)(
    'shows no account notice to a passcode (anonymous) session when the lookup is %s',
    problem => {
      mockAuth.mockReturnValue({
        user: { id: 'anon', is_anonymous: true },
        loading: false,
        hasRole: () => false,
      } as never);
      mockShows.mockReturnValue({
        ...NO_SHOWS,
        identity: { problem, retrying: false, retry: vi.fn() },
      });
      renderPage();
      expect(screen.queryByText(/for staff working another show/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByText(/nothing is running/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/nothing to sign in to/i)).not.toBeInTheDocument();
      expect(screen.getByText(/enter your show passcode to get back/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /enter a show passcode/i })).toBeInTheDocument();
    }
  );

  it('keeps the live show above the notice, with a busy Try again while retrying', () => {
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      liveShows: [{ showId: 'show-9', showName: 'Heartland', phase: 'live' }],
      identity: { problem: 'failed', retrying: true, retry: vi.fn() },
    });
    renderPage();
    const live = screen.getByRole('link', { name: /Heartland/ });
    const notice = screen.getByRole('alert');
    expect(live.compareDocumentPosition(notice)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByRole('button', { name: 'Trying again…' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(screen.getByRole('heading', { level: 2, name: /couldn't check/i })).toBeInTheDocument();
  });

  it('does not jump staff into the one upcoming show when the lookup failed', () => {
    mockRoles = [UserRole.SECRETARY];
    mockShows.mockReturnValue({
      ...NO_SHOWS,
      upcomingShows: [{ showId: 'show-9', showName: 'Heartland', phase: 'upcoming' }],
      identity: { problem: 'failed', retrying: false, retry: vi.fn() },
    });
    renderPage();
    expect(screen.queryByText('IN THE RING: show-9')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Heartland/ })).toBeInTheDocument();
  });

  // MYK9-3853: offline reopen. A card, not an auto-jump, so the show's Up button can't loop.
  it('offers a passcode session its own show', () => {
    mockAuth.mockReturnValue({
      user: {
        id: 'anon',
        is_anonymous: true,
        app_metadata: { kind: 'ringside_passcode', show_id: 'show-1', ringside_role: 'steward' },
      },
      loading: false,
      hasRole: () => false,
    } as never);
    // Offline the account lists can stay loading for good.
    mockShows.mockReturnValue({ ...NO_SHOWS, isLoading: true });
    renderPage();
    expect(screen.getByRole('link', { name: /your assigned show/i })).toHaveAttribute(
      'href',
      '/at-show/show-1'
    );
    expect(screen.getByRole('button', { name: /enter a show passcode/i })).toBeInTheDocument();
    expect(screen.queryByText(/you need a connection/i)).not.toBeInTheDocument();
  });

  it('offers no show to an anonymous session without a passcode claim', () => {
    mockAuth.mockReturnValue({
      user: { id: 'anon', is_anonymous: true, app_metadata: {} },
      loading: false,
      hasRole: () => false,
    } as never);
    renderPage();
    expect(screen.queryByRole('link', { name: /show/i })).not.toBeInTheDocument();
    expect(screen.getByText(/you need a connection/i)).toBeInTheDocument();
  });
});
