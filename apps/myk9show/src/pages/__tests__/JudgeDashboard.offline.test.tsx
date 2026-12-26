import { render } from '@/test/utils/testUtils';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JudgeDashboard from '../JudgeDashboard';
import { localIsoDate, type JudgeClass } from '../judgeStatsUtils';

const mockUseJudgeAssignments = vi.hoisted(() => vi.fn());
const mockOfflineReadiness = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/queries/useJudgeAssignments', () => ({
  useJudgeAssignments: () => mockUseJudgeAssignments(),
}));
vi.mock('@/features/offline-readiness/useOfflineReadiness', () => ({
  useOfflineReadiness: (showId: string) => mockOfflineReadiness(showId),
}));
vi.mock('@/features/at-show/useShowHasSetupSheet', () => ({
  useShowHasSetupSheet: () => true,
}));
vi.mock('@/hooks/queries/useShowOfficials', () => ({ useShowOfficials: () => ({ data: null }) }));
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
  identity: { problem: null, retrying: false, retry: vi.fn() },
  ...overrides,
});

describe('JudgeDashboard offline readiness line', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

    expect(mockOfflineReadiness).toHaveBeenCalledWith('show-1');
    expect(mockOfflineReadiness).toHaveBeenCalledWith('show-2');
    const lines = screen.getAllByTestId('judge-offline-readiness').map(l => l.textContent);
    expect(lines).toContain('Spring Trial · Ready for offline: 1 class, 8 dogs saved');
    expect(lines).toContain('Fall Trial · Ready for offline: 1 class, 5 dogs saved');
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
    await user.click(screen.getByRole('button', { name: 'Save for show day' }));
    expect(prime).toHaveBeenCalledTimes(1);
  });
});
