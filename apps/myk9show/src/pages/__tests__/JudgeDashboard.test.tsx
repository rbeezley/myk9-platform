import { render } from '@/test/utils/testUtils';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JudgeDashboard from '../JudgeDashboard';
import { localIsoDate, type JudgeClass } from '../judgeStatsUtils';
import { auditService } from '@/services/AuditService';
import { formatTrialDate } from '@myk9/core';

const mockNavigate = vi.hoisted(() => vi.fn());
const mockUseJudgeAssignments = vi.hoisted(() => vi.fn());

vi.mock('react-router-dom', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock('@/hooks/queries/useJudgeAssignments', () => ({
  useJudgeAssignments: () => mockUseJudgeAssignments(),
}));

const mockHasSetupSheet = vi.hoisted(() => vi.fn(() => true));
vi.mock('@/features/at-show/useShowHasSetupSheet', () => ({
  useShowHasSetupSheet: () => mockHasSetupSheet(),
}));

const mockOfflineReadiness = vi.hoisted(() => vi.fn());
vi.mock('@/features/offline-readiness/useOfflineReadiness', () => ({
  useOfflineReadiness: () => mockOfflineReadiness(),
}));

vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({
    data: {
      secretaries: [
        {
          personId: 'p1',
          firstName: 'Sam',
          lastName: 'Lee',
          email: 'sam@example.com',
          role: 'secretary',
        },
      ],
      chairmen: [],
      stewards: [],
    },
  }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'user-1' },
    firstName: 'Pat',
    userWithRoles: { databaseUserId: 'person-1' },
  }),
}));

vi.mock('@/services/AuditService', () => ({
  auditService: { log: vi.fn().mockResolvedValue(undefined) },
}));

const TODAY = localIsoDate(Date.now());
// Bucket fixtures in the device's own zone so device-local TODAY == "today".
const DEVICE_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

const makeAssignment = (overrides: Partial<JudgeClass> = {}): JudgeClass => ({
  id: 'assignment-1',
  showId: 'show-1',
  trialId: 'trial-1',
  classId: 'class-1',
  name: 'Interior Novice A',
  element: 'Interior',
  level: 'Novice',
  trialDate: TODAY,
  trialTimezone: DEVICE_TZ,
  scheduledTime: new Date(`${TODAY}T09:00:00`),
  ringNumber: null,
  totalEntries: 20,
  checkedInEntries: 12,
  completedEntries: 5,
  status: 'pending',
  ...overrides,
});

const hookState = (overrides: Record<string, unknown> = {}) => ({
  assignments: [] as JudgeClass[],
  isLoading: false,
  isFetching: false,
  isError: false,
  error: null,
  refetch: vi.fn(),
  ...overrides,
});

describe('JudgeDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasSetupSheet.mockReturnValue(true);
    mockOfflineReadiness.mockReturnValue({
      readiness: { ready: true, missing: [], asOf: 1 },
      priming: false,
      primeFailed: false,
      prime: vi.fn(),
    });
  });

  it('says how many classes and dogs are saved for offline when the device is ready', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({ totalEntries: 8 }),
          makeAssignment({ id: 'assignment-2', classId: 'class-2', totalEntries: 6 }),
        ],
      })
    );

    render(<JudgeDashboard />);

    expect(screen.getByTestId('judge-offline-readiness')).toHaveTextContent(
      'Ready for offline: 2 classes, 14 dogs saved'
    );
  });

  it('gives each show its own offline line with only that show classes', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({ totalEntries: 8, showId: 'show-1', showName: 'Spring Trial' }),
          makeAssignment({
            id: 'assignment-2',
            classId: 'class-2',
            showId: 'show-2',
            showName: 'Fall Trial',
            totalEntries: 5,
          }),
        ],
      })
    );

    render(<JudgeDashboard />);

    const lines = screen.getAllByTestId('judge-offline-readiness').map(l => l.textContent);
    expect(lines).toContain('Spring Trial: Ready for offline: 1 class, 8 dogs saved');
    expect(lines).toContain('Fall Trial: Ready for offline: 1 class, 5 dogs saved');
  });

  it('leaves the dog count out when a class has no entry count yet', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({ assignments: [makeAssignment({ totalEntries: 0, entryCountsAvailable: false })] })
    );

    render(<JudgeDashboard />);

    expect(screen.getByTestId('judge-offline-readiness')).toHaveTextContent(
      'Ready for offline: 1 class saved'
    );
  });

  it('warns and offers a save when the device is not ready', async () => {
    const prime = vi.fn();
    mockOfflineReadiness.mockReturnValue({
      readiness: { ready: false, missing: ['entries'], asOf: null },
      priming: false,
      primeFailed: false,
      prime,
    });
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    const { user } = render(<JudgeDashboard />);

    expect(screen.getByTestId('judge-offline-readiness')).toHaveTextContent(/not saved/i);
    await user.click(screen.getByRole('button', { name: 'Save to this device' }));
    expect(prime).toHaveBeenCalledTimes(1);
  });

  it('shows a loading state while assignments are fetching', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ isLoading: true }));

    render(<JudgeDashboard />);

    expect(screen.getByRole('status', { name: /loading your assignments/i })).toBeInTheDocument();
  });

  it('shows a plain-English error state and retries on click', async () => {
    const refetch = vi.fn();
    mockUseJudgeAssignments.mockReturnValue(hookState({ isError: true, refetch }));

    const { user } = render(<JudgeDashboard />);

    expect(screen.getByText(/we couldn(')?t load your assignments/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('shows guidance when the judge has no assignments at all', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState());

    render(<JudgeDashboard />);

    expect(screen.getByText('No Judging Assignments Yet')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /open ringside scoring/i })
    ).not.toBeInTheDocument();
  });

  it('opens ringside scoring for the active show from the header button', async () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    const { user } = render(<JudgeDashboard />);

    await user.click(screen.getByRole('button', { name: /open ringside scoring/i }));

    expect(mockNavigate).toHaveBeenCalledWith('/at-show/show-1');
  });

  it('uses the shared touch-size contract for frequent judge actions', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment(),
          makeAssignment({ id: 'assignment-completed', status: 'completed' }),
        ],
      })
    );

    render(<JudgeDashboard />);

    for (const action of screen.getAllByRole('button', {
      name: /open ringside scoring|^start judging|view results/i,
    })) {
      expect(action.className).toContain('min-h-11');
      expect(action.className).toContain('sm:min-h-12');
    }
  });

  it('deep-links Start Judging to the ringside class entry list', async () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    const { user } = render(<JudgeDashboard />);

    await user.click(screen.getByRole('button', { name: /^start judging/i }));

    expect(mockNavigate).toHaveBeenCalledWith('/at-show/show-1/class/class-1');
  });

  it('announces an assignment status once through visible badge text', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    render(<JudgeDashboard />);

    expect(screen.getByText('Not started')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Not started' })).not.toBeInTheDocument();
  });

  it('does not present a cold entry replica as a confident zero', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({ assignments: [makeAssignment({ entryCountsAvailable: false })] })
    );

    render(<JudgeDashboard />);

    expect(screen.getAllByText(/entry totals unavailable/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/0 of 0 entries scored/)).not.toBeInTheDocument();
  });

  it('labels the action Continue Judging for an in-progress class', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({ assignments: [makeAssignment({ status: 'in-progress' })] })
    );

    render(<JudgeDashboard />);

    expect(screen.getByRole('button', { name: /^continue judging/i })).toBeInTheDocument();
  });

  it('links View Results on a completed class to the ringside entry list', async () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({ id: 'assignment-9', classId: 'class-9', status: 'completed' }),
        ],
      })
    );

    const { user } = render(<JudgeDashboard />);

    await user.click(screen.getAllByRole('button', { name: /view results/i })[0]);

    expect(mockNavigate).toHaveBeenCalledWith('/at-show/show-1/class/class-9');
  });

  it('disables Retry while the refetch is in flight', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ isError: true, isFetching: true }));

    render(<JudgeDashboard />);

    expect(screen.getByRole('button', { name: /trying again/i })).toBeDisabled();
  });

  it('shows upcoming assignments with their date and no judging action', async () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({
            id: 'u1',
            name: 'Future Container Class',
            trialDate: '2099-01-05',
            scheduledTime: new Date('2099-01-05T09:00:00'),
          }),
        ],
      })
    );

    const { user } = render(<JudgeDashboard />);

    // Today is empty but assignments exist: the "No Classes Today" state, with
    // its pointer to Upcoming (the e2e check of this state moved to the seeded
    // show-day class, so it lives here now).
    expect(screen.getByRole('heading', { name: 'No Classes Today' })).toBeInTheDocument();
    expect(screen.getByText(/Your next assignment is under Upcoming/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^upcoming/i }));

    expect(screen.getByText('Future Container Class')).toBeInTheDocument();
    const expectedDate = new Date('2099-01-05T09:00:00').toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
    });
    expect(screen.getByText(new RegExp(`${expectedDate} · `))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^start judging/i })).not.toBeInTheDocument();
  });

  it('labels the past section "Past" and offers no Start Judging but an Open class action on a past not-started class', async () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({
            id: 'p1',
            classId: 'class-past',
            name: 'Container Novice A',
            trialDate: '2020-01-01',
            scheduledTime: new Date('2020-01-01T00:00:00'),
            hasStartTime: false,
            totalEntries: 2,
            completedEntries: 0,
            status: 'pending',
          }),
        ],
      })
    );

    const { user } = render(<JudgeDashboard />);

    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^past/i }));

    expect(screen.getByText('Container Novice A')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^start judging/i })).not.toBeInTheDocument();

    const auditCallsBefore = vi.mocked(auditService.log).mock.calls.length;
    await user.click(screen.getByRole('button', { name: /open class/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/at-show/show-1/class/class-past');
    // Opening a past class is not starting it: no start_judging audit entry.
    expect(vi.mocked(auditService.log).mock.calls.length).toBe(auditCallsBefore);
  });

  it('keeps Continue Judging for a past in-progress class', async () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({
            id: 'p2',
            classId: 'class-past-ip',
            trialDate: '2020-01-01',
            scheduledTime: new Date('2020-01-01T09:00:00'),
            status: 'in-progress',
          }),
        ],
      })
    );

    const { user } = render(<JudgeDashboard />);

    await user.click(screen.getByRole('button', { name: /^past/i }));
    await user.click(screen.getByRole('button', { name: /^continue judging/i }));

    expect(mockNavigate).toHaveBeenCalledWith('/at-show/show-1/class/class-past-ip');
  });

  it('shows no clock time for a class without a start time', async () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({
            id: 'u1',
            trialDate: '2999-11-09',
            scheduledTime: new Date('2999-11-09T00:00:00'),
            hasStartTime: false,
          }),
        ],
      })
    );

    const { user } = render(<JudgeDashboard />);

    await user.click(screen.getByRole('button', { name: /^upcoming/i }));

    expect(screen.queryByText(/12:00/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d{1,2}:\d{2}/)).not.toBeInTheDocument();
  });

  it('describes the page without promising management, and never claims a fixed "On schedule"', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({ totalEntries: 10, completedEntries: 10, status: 'completed' }),
        ],
      })
    );

    render(<JudgeDashboard />);

    expect(
      screen.getByText(/1 class today · 1 completed · 10 of 10 entries scored/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/manage your judging/i)).not.toBeInTheDocument();
    expect(screen.queryByText('On schedule')).not.toBeInTheDocument();
  });

  it('does not render the removed dead buttons', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    render(<JudgeDashboard />);

    expect(screen.queryByRole('button', { name: /view schedule/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /open timer practice/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /view guidelines/i })).not.toBeInTheDocument();
  });
  it('names the show and trial on every card so same-named classes are distinguishable (MYK9-1342)', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({
            id: 'a1',
            name: 'Container Novice A',
            showId: 'show-1',
            showName: 'Fall Classic',
            trialLabel: 'Trial 1',
          }),
          makeAssignment({
            id: 'a2',
            name: 'Container Novice A',
            showId: 'show-2',
            showName: 'Harvest Nosework',
            trialLabel: 'Trial 1',
          }),
          makeAssignment({
            id: 'a3',
            name: 'Container Novice A',
            showId: 'show-1',
            trialId: 'trial-2',
            showName: 'Fall Classic',
            trialLabel: 'Trial 2',
          }),
        ],
      })
    );

    render(<JudgeDashboard />);

    const dateText = formatTrialDate(TODAY);
    expect(screen.getByText(`Fall Classic · Trial 1 · ${dateText}`)).toBeInTheDocument();
    expect(screen.getByText(`Harvest Nosework · Trial 1 · ${dateText}`)).toBeInTheDocument();
    expect(screen.getByText(`Fall Classic · Trial 2 · ${dateText}`)).toBeInTheDocument();
  });

  it('prints the trial date once in sections whose meta line already shows it', async () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({
            id: 'u1',
            trialDate: '2099-01-05',
            scheduledTime: new Date('2099-01-05T09:00:00'),
            showName: 'Future Show',
            trialLabel: 'Trial 2',
          }),
        ],
      })
    );

    const { user } = render(<JudgeDashboard />);
    await user.click(screen.getByRole('button', { name: /^upcoming/i }));

    expect(screen.getByText('Future Show · Trial 2')).toBeInTheDocument();
    expect(screen.queryByText(/Future Show · Trial 2 · /)).not.toBeInTheDocument();
  });

  it('renders no label line for an assignment without show or trial names', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    render(<JudgeDashboard />);

    expect(screen.queryByText(/Trial/)).not.toBeInTheDocument();
  });

  it('has no stat tiles, tabs or gradient greeting (MYK9-2878)', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    render(<JudgeDashboard />);

    expect(screen.getByRole('heading', { level: 1 }).className).not.toContain('bg-clip-text');
    expect(screen.queryByText('Completion Rate')).not.toBeInTheDocument();
    expect(screen.queryByText('Total Entries')).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('summarizes the day in one line under the greeting', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({ id: 'a1', totalEntries: 1, completedEntries: 1, status: 'completed' }),
          makeAssignment({ id: 'a2', classId: 'class-2', totalEntries: 1, completedEntries: 0 }),
        ],
      })
    );

    render(<JudgeDashboard />);

    expect(
      screen.getByText('2 classes today · 1 completed · 1 of 2 entries scored')
    ).toBeInTheDocument();
  });

  it('starts with Today open and Upcoming and Past collapsed', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    render(<JudgeDashboard />);

    expect(screen.getByRole('button', { name: /^today/i })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByRole('button', { name: /^upcoming/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.getByRole('button', { name: /^past/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('links a today class to its setup sheet and marks the next class', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    render(<JudgeDashboard />);

    expect(screen.getByRole('link', { name: 'Setup sheet' })).toHaveAttribute(
      'href',
      '/at-show/show-1/setup-sheet'
    );
    expect(screen.getByText(/Next up/)).toBeInTheDocument();
  });

  it("shows the show secretary with a mailto link under today's classes, and no phone (MYK9-2879)", () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    render(<JudgeDashboard />);

    expect(screen.getByTestId('judge-show-secretary')).toHaveTextContent('Show secretary: Sam Lee');
    expect(screen.getByRole('link', { name: 'sam@example.com' })).toHaveAttribute(
      'href',
      'mailto:sam@example.com'
    );
  });

  it('shows no secretary line when there are no classes today', () => {
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [] }));

    render(<JudgeDashboard />);

    expect(screen.queryByTestId('judge-show-secretary')).not.toBeInTheDocument();
  });

  it('offers no Setup sheet link where the show has no setup sheet (ASCA)', () => {
    mockHasSetupSheet.mockReturnValue(false);
    mockUseJudgeAssignments.mockReturnValue(hookState({ assignments: [makeAssignment()] }));

    render(<JudgeDashboard />);

    expect(screen.queryByRole('link', { name: 'Setup sheet' })).not.toBeInTheDocument();
  });

  it('lists a class finished today under Today only, not again under Past', () => {
    mockUseJudgeAssignments.mockReturnValue(
      hookState({
        assignments: [
          makeAssignment({ id: 'done-today', name: 'Done Today', status: 'completed' }),
        ],
      })
    );

    render(<JudgeDashboard />);

    expect(screen.getAllByText('Done Today')).toHaveLength(1);
    expect(screen.getByTestId('judge-section-count-past')).toHaveTextContent('0 classes');
  });
});
