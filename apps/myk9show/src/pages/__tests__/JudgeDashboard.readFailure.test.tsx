import { createTestQueryClient, render } from '@/test/utils/testUtils';
import { act, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JudgeDashboard from '../JudgeDashboard';
import { localIsoDate, type JudgeClass } from '../judgeStatsUtils';

// MYK9-3597: the whole page against the real query, so a failed read and its retry
// move the header and the body together.
const mockRead = vi.hoisted(() => vi.fn());
const mockAuth = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock('@/services/database/_shared/replication-fallback', () => ({
  withReplicationFallback: () => mockRead(),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' }, firstName: 'Pat', ...mockAuth.current }),
}));
vi.mock('@/services/AuditService', () => ({
  auditService: { log: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock('@/features/at-show/useShowHasSetupSheet', () => ({
  useShowHasSetupSheet: () => true,
}));
vi.mock('@/features/offline-readiness/useOfflineReadiness', () => ({
  useOfflineReadiness: () => ({
    readiness: null,
    priming: false,
    primeFailed: false,
    prime: vi.fn(),
  }),
}));
vi.mock('@/hooks/queries/useShowOfficials', () => ({ useShowOfficials: () => ({ data: null }) }));

const makeAssignment = (overrides: Partial<JudgeClass> = {}): JudgeClass => ({
  id: 'assignment-1',
  showId: 'show-1',
  trialId: 'trial-1',
  classId: 'class-1',
  name: 'Interior Novice A',
  element: 'Interior',
  level: 'Novice',
  trialDate: localIsoDate(Date.now()),
  trialTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  scheduledTime: new Date(`${localIsoDate(Date.now())}T09:00:00`),
  ringNumber: null,
  totalEntries: 20,
  checkedInEntries: 12,
  completedEntries: 5,
  status: 'pending',
  ...overrides,
});

describe('JudgeDashboard when the read fails', () => {
  beforeEach(() => {
    mockRead.mockReset();
    mockAuth.current = { personId: 'person-1' };
  });

  it('claims nothing about today, then shows the day after Try again succeeds', async () => {
    mockRead.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([]);

    const { user } = render(<JudgeDashboard />);

    expect(await screen.findByText(/we couldn.t load your assignments/i)).toBeInTheDocument();
    expect(screen.queryByText(/no classes today/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/loading your assignments/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('No classes today')).toBeInTheDocument();
    expect(screen.queryByText(/we couldn.t load/i)).not.toBeInTheDocument();
  });

  it('keeps the classes that loaded last, with a notice, when a refresh fails', async () => {
    const queryClient = createTestQueryClient();
    mockRead.mockResolvedValueOnce([makeAssignment()]).mockRejectedValue(new Error('offline'));

    const { user } = render(<JudgeDashboard />, { queryClient });
    await screen.findByRole('button', { name: /^start judging/i });
    await act(() => queryClient.refetchQueries());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /couldn.t refresh your assignments/i
    );
    expect(screen.getByRole('button', { name: /^start judging/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open ringside scoring/i })).toBeInTheDocument();
    expect(screen.queryByText(/classes? today ·/)).not.toBeInTheDocument();

    mockRead.mockResolvedValue([makeAssignment()]);
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/1 class today ·/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('calls no section empty from a list that failed to refresh', async () => {
    const queryClient = createTestQueryClient();
    mockRead
      .mockResolvedValueOnce([
        makeAssignment({
          trialDate: '2099-01-05',
          scheduledTime: new Date('2099-01-05T09:00:00'),
        }),
      ])
      .mockRejectedValue(new Error('offline'));

    const { user } = render(<JudgeDashboard />, { queryClient });
    await screen.findByRole('heading', { name: 'No Classes Today' });
    await act(() => queryClient.refetchQueries());

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/no classes today/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/you have no classes/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('judge-section-count-today')).not.toBeInTheDocument();
    expect(screen.getByTestId('judge-section-count-upcoming')).toHaveTextContent('1 class');
    await user.click(screen.getByRole('button', { name: /^past/i }));
    expect(screen.queryByText(/no past classes/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('Nothing here in what loaded last.')).toHaveLength(2);
  });
});

describe('JudgeDashboard with no person id (MYK9-3603)', () => {
  const retry = vi.fn();
  const lookup = (fetching: boolean, failed: boolean) => ({
    personId: null,
    personIdentityState: 'unresolved',
    personIdentityLookup: { fetching, failed, retry },
  });

  beforeEach(() => {
    mockRead.mockReset().mockResolvedValue([]);
    retry.mockReset();
    mockAuth.current = lookup(false, true);
  });

  it('offers Try again when the lookup failed, and keeps the block while it runs', async () => {
    const { user, rerender } = render(<JudgeDashboard />);

    expect(screen.getByText(/we couldn.t load your assignments/i)).toBeInTheDocument();
    expect(screen.queryByText(/loading your assignments/i)).not.toBeInTheDocument();

    retry.mockImplementation(() => {
      mockAuth.current = lookup(true, false);
    });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    rerender(<JudgeDashboard />);
    const busy = screen.getByRole('button', { name: 'Trying again…' });
    expect(busy).toHaveFocus();
    await user.click(busy);
    expect(retry).toHaveBeenCalledTimes(1);

    // It fails again: the same button comes back, still focused.
    mockAuth.current = lookup(false, true);
    rerender(<JudgeDashboard />);
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();

    mockAuth.current = { personId: 'person-1', personIdentityState: 'resolved' };
    rerender(<JudgeDashboard />);
    expect(await screen.findByText('No classes today')).toBeInTheDocument();
    expect(screen.queryByText(/we couldn.t load/i)).not.toBeInTheDocument();
  });

  it('says so when the account has no person record', () => {
    mockAuth.current = { ...lookup(false, false), personIdentityState: 'missing' };

    render(<JudgeDashboard />);

    expect(
      screen.getByRole('heading', { name: 'No person record for this account' })
    ).toBeInTheDocument();
    expect(screen.getByText(/isn.t linked to a person record/i)).toBeInTheDocument();
    expect(screen.queryByText(/loading your assignments/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/no judging assignments/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('keeps the error up while the lookup re-checks on its own', () => {
    const { rerender } = render(<JudgeDashboard />);

    mockAuth.current = lookup(true, false);
    rerender(<JudgeDashboard />);

    expect(screen.getByRole('alert')).toHaveTextContent(/we couldn.t load your assignments/i);
    expect(screen.queryByText(/loading your assignments/i)).not.toBeInTheDocument();
  });

  it('offers no Try again offline', () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    mockAuth.current = lookup(false, false);

    render(<JudgeDashboard />);

    expect(screen.getByRole('alert')).toHaveTextContent(/you.re offline/i);
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
    onLine.mockRestore();
  });

  it('keeps loading while the lookup can still answer', () => {
    mockAuth.current = lookup(true, false);

    render(<JudgeDashboard />);

    expect(screen.getAllByText('Loading your assignments…').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
  });
});
