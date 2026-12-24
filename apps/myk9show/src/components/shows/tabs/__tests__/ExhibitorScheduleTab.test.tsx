import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Trial } from '@/components/trials/types/trial.types';
import { ExhibitorScheduleTab } from '../ExhibitorScheduleTab';

vi.mock('@/components/shows/overview/ScheduleSummary', () => ({
  ScheduleSummary: ({ trialZones }: { trialZones?: ReadonlyMap<string, string> }) => (
    <div data-testid="schedule-summary" data-zones={JSON.stringify([...(trialZones ?? [])])} />
  ),
}));
vi.mock('../ShowTrialsSection', () => ({
  ShowTrialsSection: () => <div data-testid="trials" />,
}));
vi.mock('../ClassesTab', () => ({
  ClassesTab: ({ hideRing }: { hideRing: boolean }) => (
    <div data-testid="classes" data-hide-ring={String(hideRing)} />
  ),
}));

function renderSchedule(trials: Trial[] = [], hash = '') {
  return render(
    <MemoryRouter initialEntries={[`/shows/show-1?tab=schedule${hash}`]}>
      <ExhibitorScheduleTab
        showId="show-1"
        classes={[]}
        trials={trials}
        trialStats={{}}
        hasUserEntries={false}
      />
    </MemoryRouter>
  );
}

describe('ExhibitorScheduleTab', () => {
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    scrollIntoView.mockClear();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
  });

  it('opens with the schedule, trials and classes on screen', () => {
    renderSchedule();
    expect(screen.getByTestId('schedule-summary')).toBeInTheDocument();
    expect(screen.getByTestId('trials')).toBeInTheDocument();
    expect(screen.getByTestId('classes')).toBeInTheDocument();
  });

  it("gives the schedule each trial's zone (MYK9-3464)", () => {
    renderSchedule([{ id: 'trial-1', timezone: 'America/Chicago' } as unknown as Trial]);
    expect(screen.getByTestId('schedule-summary')).toHaveAttribute(
      'data-zones',
      JSON.stringify([['trial-1', 'America/Chicago']])
    );
  });

  it.each([
    ['Scent Work', 'true'],
    ['Agility', 'false'],
  ])('sets the ring column for a %s trial', (trialType, hidden) => {
    renderSchedule([{ id: 't1', trialType } as unknown as Trial]);
    expect(screen.getByTestId('classes')).toHaveAttribute('data-hide-ring', hidden);
  });

  it.each(['#classes', '#trials'])('scrolls to the section the link names with %s', hash => {
    renderSchedule([], hash);
    expect(scrollIntoView).toHaveBeenCalled();
  });
});
