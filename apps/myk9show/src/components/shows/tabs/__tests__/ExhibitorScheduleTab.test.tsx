import { describe, it, expect, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { useLocation, useNavigate } from 'react-router-dom';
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
  // An input stands for the list's own search box: its value is the tab's state.
  ClassesTab: ({ hideRing }: { hideRing: boolean }) => (
    <input data-testid="classes" data-hide-ring={String(hideRing)} aria-label="Search classes" />
  ),
}));

function Address() {
  const navigate = useNavigate();
  const { hash } = useLocation();
  return (
    <>
      <output data-testid="hash">{hash}</output>
      <button onClick={() => navigate('?tab=schedule#classes')}>Follow a classes link</button>
    </>
  );
}

function renderSchedule(trials: Trial[] = [], hash = '') {
  return render(
    <>
      <ExhibitorScheduleTab
        showId="show-1"
        classes={[]}
        trials={trials}
        trialStats={{}}
        hasUserEntries={false}
      />
      <Address />
    </>,
    { initialRoute: `/shows/show-1?tab=schedule${hash}` }
  );
}

describe('ExhibitorScheduleTab', () => {
  it('opens on the classes', () => {
    renderSchedule();
    expect(screen.getByTestId('classes')).toBeInTheDocument();
    expect(screen.queryByTestId('trials')).not.toBeInTheDocument();
  });

  it('shows the trials, and not the classes above them, for a link to them', () => {
    renderSchedule([], '#trials');
    expect(screen.getByTestId('schedule-summary')).toBeInTheDocument();
    expect(screen.getByTestId('trials')).toBeInTheDocument();
    expect(screen.queryByTestId('classes')).not.toBeInTheDocument();
  });

  it('switches between the two and says which in the address', async () => {
    const user = userEvent.setup();
    renderSchedule();
    await user.click(screen.getByRole('button', { name: 'Trials' }));
    expect(screen.getByTestId('hash')).toHaveTextContent('#trials');
    expect(screen.getByRole('button', { name: 'Trials' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Classes' }));
    expect(screen.getByTestId('classes')).toBeInTheDocument();
  });

  it('starts the classes over each time a link to them is followed', async () => {
    const user = userEvent.setup();
    renderSchedule();
    for (let i = 0; i < 2; i++) {
      await user.type(screen.getByRole('textbox', { name: 'Search classes' }), 'buried');
      await user.click(screen.getByRole('button', { name: 'Follow a classes link' }));
      expect(screen.getByRole('textbox', { name: 'Search classes' })).toHaveValue('');
    }
  });

  it("gives the schedule each trial's zone (MYK9-3464)", () => {
    renderSchedule([{ id: 'trial-1', timezone: 'America/Chicago' } as unknown as Trial], '#trials');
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
});
