import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JudgeStatsPage from './JudgeStatsPage';

const mockStats = vi.hoisted(() => vi.fn());
const mockUpcoming = vi.hoisted(() => vi.fn());
const mockQualifications = vi.hoisted(() => vi.fn());
const mockAuth = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const mockOnline = vi.hoisted(() => ({ current: true }));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => mockAuth.current,
}));

vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => mockOnline.current,
}));

vi.mock('@/hooks/queries/useJudgeAnalyticsQuery', () => ({
  useMyJudgeStats: (personId: string | undefined) => mockStats(personId),
  useUpcomingJudgeAssignments: (personId: string | undefined) => mockUpcoming(personId),
  useJudgeQualificationSummary: (personId: string | undefined) => mockQualifications(personId),
}));

describe('JudgeStatsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOnline.current = true;
    mockAuth.current = {
      user: { id: 'auth-user-uuid' },
      personId: 'person-123',
      personIdentityState: 'resolved',
    };
    mockStats.mockReturnValue({ data: null, isLoading: false });
    mockUpcoming.mockReturnValue({ data: [], isLoading: false });
    mockQualifications.mockReturnValue({
      data: {
        total_qualifications: 0,
        active_qualifications: 0,
        expiring_soon: 0,
        organizations: [],
        disciplines: [],
      },
      isLoading: false,
    });
  });

  it('queries judge analytics with the database person ID', () => {
    render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

    expect(mockStats).toHaveBeenCalledWith('person-123');
    expect(mockUpcoming).toHaveBeenCalledWith('person-123');
    expect(mockQualifications).toHaveBeenCalledWith('person-123');
  });

  it('names the class on each upcoming row so one show is not listed repeatedly', () => {
    const base = {
      show_name: 'Heartland Scent Work Classic',
      show_start_date: '2026-12-07T00:00:00Z',
      status: 'confirmed',
    };
    mockUpcoming.mockReturnValue({
      data: [
        { ...base, id: 'a1', class_label: 'Interior Novice A' },
        { ...base, id: 'a2', class_label: 'Container Advanced' },
      ],
      isLoading: false,
    });

    render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

    expect(screen.getByText('Interior Novice A')).toBeInTheDocument();
    expect(screen.getByText('Container Advanced')).toBeInTheDocument();
  });

  it('does not claim a secretary fee figure it does not have', () => {
    mockStats.mockReturnValue({
      data: { showsJudged: 1, classesJudged: 2, totalFees: null, statusBreakdown: {} },
      isLoading: false,
    });

    render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

    expect(screen.getByText('Not shown on this dashboard')).toBeInTheDocument();
    expect(screen.queryByText(/secretary/i)).not.toBeInTheDocument();
  });

  describe('upcoming assignment date (MYK9-1174)', () => {
    const originalTimezone = process.env.TZ;
    afterEach(() => {
      if (originalTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimezone;
    });

    it.each(['America/Chicago', 'America/Los_Angeles', 'UTC'])(
      'shows the show’s own calendar day in %s',
      timezone => {
        process.env.TZ = timezone;
        mockUpcoming.mockReturnValue({
          data: [
            {
              id: 'a1',
              show_name: 'Heartland Scent Work Classic',
              // shows.start_date round-trips as a midnight-UTC instant.
              show_start_date: '2026-11-09T00:00:00Z',
              status: 'confirmed',
            },
          ],
          isLoading: false,
        });

        render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

        expect(screen.getByText(/Nov 9, 2026/)).toBeInTheDocument();
        expect(screen.queryByText(/Nov 8, 2026|11\/8\/2026/)).not.toBeInTheDocument();
      }
    );
  });

  describe('a read that has not answered (MYK9-3523)', () => {
    const unanswered = (state: { isError?: boolean; fetchStatus?: string }) => ({
      data: undefined,
      isError: false,
      fetchStatus: 'idle',
      errorUpdateCount: 0,
      refetch: vi.fn(),
      ...state,
    });

    function setAll(result: ReturnType<typeof unanswered>) {
      mockStats.mockReturnValue(result);
      mockUpcoming.mockReturnValue(result);
      mockQualifications.mockReturnValue(result);
    }

    function expectNoClaims() {
      expect(screen.queryByText('No assignments this year.')).not.toBeInTheDocument();
      expect(screen.queryByText('No upcoming assignments.')).not.toBeInTheDocument();
      expect(screen.queryByText('No qualifications on file.')).not.toBeInTheDocument();
      expect(screen.queryByText('0')).not.toBeInTheDocument();
    }

    it.each([
      ['failed', { isError: true }],
      ['is paused', { fetchStatus: 'paused' }],
    ])('offers Try again, not zeros, when the read %s', (_name, state) => {
      const result = unanswered(state);
      setAll(result);

      render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

      expectNoClaims();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(result.refetch).toHaveBeenCalledTimes(3);
    });

    it('retries only the read that failed and keeps the answered ones', () => {
      const failed = unanswered({ isError: true });
      const refetchStats = vi.fn();
      mockStats.mockReturnValue({
        data: { showsJudged: 4, classesJudged: 9, totalFees: null, statusBreakdown: {} },
        refetch: refetchStats,
      });
      mockUpcoming.mockReturnValue(failed);

      render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

      expect(screen.getByText('9')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('some of your stats');
      expect(screen.queryByText('No upcoming assignments.')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(failed.refetch).toHaveBeenCalledTimes(1);
      expect(refetchStats).not.toHaveBeenCalled();
    });

    it('says so when a refresh failed over figures already loaded', () => {
      mockUpcoming.mockReturnValue({ data: [], isError: true, refetch: vi.fn() });

      render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

      expect(screen.getByRole('alert')).toHaveTextContent('Showing what loaded last');
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });

    it('waits, without claiming anything, while the judge identity is resolving', () => {
      mockAuth.current = {
        personId: null,
        personIdentityState: 'unresolved',
        personIdentityLookup: { fetching: true, failed: false, retry: vi.fn() },
      };
      setAll(unanswered({}));

      render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

      expectNoClaims();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('offers Try again for the identity when the lookup failed', () => {
      const retry = vi.fn();
      mockAuth.current = {
        personId: null,
        personIdentityState: 'unresolved',
        personIdentityLookup: { fetching: false, failed: true, retry },
      };
      setAll(unanswered({}));

      render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

      expectNoClaims();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(retry).toHaveBeenCalledTimes(1);
    });

    it('says it is offline, with no button that could do nothing', () => {
      mockOnline.current = false;
      mockAuth.current = { personId: null, personIdentityState: 'unresolved' };
      setAll(unanswered({}));

      render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

      expectNoClaims();
      expect(screen.getByRole('alert')).toHaveTextContent("You're offline");
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    });

    it('does not blame the connection when the account has no person record', () => {
      // A background re-check (window focus) is in flight.
      mockAuth.current = {
        personId: null,
        personIdentityState: 'missing',
        personIdentityLookup: { fetching: true, failed: false, retry: vi.fn() },
      };
      setAll(unanswered({}));

      render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

      expect(screen.getByRole('alert')).toHaveTextContent('person record');
      expect(screen.getByRole('alert')).not.toHaveTextContent('connection');
    });

    it('keeps the notice and ignores presses while asking again', () => {
      const result = unanswered({ fetchStatus: 'fetching' });
      result.errorUpdateCount = 1;
      setAll(result);

      render(<JudgeStatsPage />, { initialRoute: '/judge/stats' });

      fireEvent.click(screen.getByRole('button', { name: /Trying again/ }));
      expect(result.refetch).not.toHaveBeenCalled();
      expectNoClaims();
    });
  });
});
