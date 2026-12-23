import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TrialTimeline } from '../TrialTimeline';
import type { JudgeTimelineData } from '../schedule-timeline.types';
import { CLASS_STATUS } from '@myk9/core';

const mockData: JudgeTimelineData[] = [
  {
    judgeId: 'j1',
    judgeName: 'Jane Smith',
    ringNumber: null,
    elements: [
      {
        element: 'Container',
        startTime: '08:00:00',
        levelRange: 'Novice–Master',
        status: CLASS_STATUS.COMPLETED,
        levels: [
          {
            classId: 'c1',
            className: 'Container Novice',
            level: 'Novice',
            status: CLASS_STATUS.COMPLETED,
            entryCount: 12,
            startTime: null,
          },
          {
            classId: 'c2',
            className: 'Container Advanced',
            level: 'Advanced',
            status: CLASS_STATUS.COMPLETED,
            entryCount: 8,
            startTime: null,
          },
        ],
        completedCount: 2,
        totalCount: 2,
      },
      {
        element: 'Buried',
        startTime: '09:30:00',
        levelRange: 'Nov–Adv',
        status: CLASS_STATUS.IN_PROGRESS,
        levels: [
          {
            classId: 'c3',
            className: 'Buried Novice',
            level: 'Novice',
            status: CLASS_STATUS.COMPLETED,
            entryCount: 10,
            startTime: null,
          },
          {
            classId: 'c4',
            className: 'Buried Advanced',
            level: 'Advanced',
            status: CLASS_STATUS.IN_PROGRESS,
            entryCount: 8,
            startTime: null,
          },
        ],
        completedCount: 1,
        totalCount: 2,
      },
    ],
  },
];

vi.mock('@/hooks/queries/useTrialTimeline', () => ({
  useTrialTimeline: () => ({ data: mockData, isLoading: false, error: null, refetch: vi.fn() }),
}));

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('TrialTimeline', () => {
  it('renders judge name', () => {
    renderWithRouter(<TrialTimeline trialId="t1" showId="s1" />);
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
  });

  it('renders judge initials', () => {
    renderWithRouter(<TrialTimeline trialId="t1" showId="s1" />);
    expect(screen.getByText('JS')).toBeInTheDocument();
  });

  it('renders element names', () => {
    renderWithRouter(<TrialTimeline trialId="t1" showId="s1" />);
    expect(screen.getByText('Container')).toBeInTheDocument();
    expect(screen.getByText('Buried')).toBeInTheDocument();
  });

  it('renders progress fractions', () => {
    renderWithRouter(<TrialTimeline trialId="t1" showId="s1" />);
    expect(screen.getByText('2/2 ✓')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
  });

  it('auto-expands in-progress element showing levels', () => {
    renderWithRouter(<TrialTimeline trialId="t1" showId="s1" />);
    expect(screen.getByText('Novice')).toBeInTheDocument();
    expect(screen.getByText('Advanced')).toBeInTheDocument();
  });

  it('shows entry counts in expanded levels', () => {
    renderWithRouter(<TrialTimeline trialId="t1" showId="s1" />);
    expect(screen.getByText('10 entries')).toBeInTheDocument();
    expect(screen.getByText('8 entries')).toBeInTheDocument();
  });

  it('names a past unscored element "Awaiting results" (MYK9-3464)', () => {
    const element = mockData[0]!.elements[0]!;
    const saved = element.status;
    element.status = CLASS_STATUS.SCHEDULED;
    try {
      renderWithRouter(
        <TrialTimeline
          trialId="t1"
          showId="s1"
          trialDate="2020-01-01"
          trialTimezone="America/Chicago"
        />
      );
      expect(screen.getByRole('img', { name: 'Awaiting results' })).toBeInTheDocument();
    } finally {
      element.status = saved;
    }
  });
});
