import userEvent from '@testing-library/user-event';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { ExhibitorDetailsTab } from '../ExhibitorDetailsTab';

vi.mock('@/components/shows/overview/ScheduleSummary', () => ({
  ScheduleSummary: ({ trialZones }: { trialZones?: ReadonlyMap<string, string> }) => (
    <div data-testid="schedule-summary" data-zones={JSON.stringify([...(trialZones ?? [])])} />
  ),
}));
vi.mock('@/components/shows/overview/ShowOfficials', () => ({
  ShowOfficials: () => <div data-testid="show-officials" />,
}));
vi.mock('@/components/shows/overview/JudgesList', () => ({
  JudgesList: ({ judges }: { judges: unknown[] }) => (
    <div data-testid="judges-list">{judges.length} judges</div>
  ),
}));
vi.mock('@/components/shows/overview/VenueMap', () => ({
  VenueMap: () => <div data-testid="venue-map" />,
}));
vi.mock('@/components/shows/overview/ShareEvent', () => ({
  ShareEvent: () => <div data-testid="share-event" />,
}));
vi.mock('@/components/shows/overview/MoreFromClub', () => ({
  MoreFromClub: () => <div data-testid="more-from-club" />,
}));
vi.mock('@/components/secretary/ShowAccessCodesCard', () => ({
  ShowAccessCodesCard: ({
    canLoadCodes,
    canRegenerate,
  }: {
    canLoadCodes?: boolean;
    canRegenerate?: boolean;
  }) => (
    <div
      data-testid="show-access-codes"
      data-can-load={String(Boolean(canLoadCodes))}
      data-can-regenerate={String(Boolean(canRegenerate))}
    />
  ),
}));
vi.mock('@/features/_shared/landing/PremiumDownloadSection', () => ({
  PremiumDownloadSection: ({ show }: { show: Show }) => (
    <div data-testid="premium-download">{show.id}</div>
  ),
}));
vi.mock('@/features/_shared/landing/WithdrawalPolicySection', () => ({
  WithdrawalPolicySection: ({ showId }: { showId: string }) => (
    <div data-testid="withdrawal-policy">{showId}</div>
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

const assignedJudges = [{ judgeId: 'j1', judgeName: 'Judge One', assignedDate: '2026-03-21' }];

function renderDetails(
  trials: Trial[] = [],
  initialEntry = '/shows/show-1?tab=details',
  isAuthenticated = true
) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ExhibitorDetailsTab
        show={{ id: 'show-1', name: 'Show', assignedJudges } as unknown as Show}
        isAuthenticated={isAuthenticated}
        judges={assignedJudges}
        classes={[]}
        trials={trials}
        trialStats={{}}
        hasUserEntries={false}
      />
    </MemoryRouter>
  );
}

const open = (name: string) => userEvent.setup().click(screen.getByRole('button', { name }));

describe('ExhibitorDetailsTab', () => {
  it("gives the schedule each trial's zone (MYK9-3464)", async () => {
    renderDetails([{ id: 'trial-1', timezone: 'America/Chicago' } as unknown as Trial]);
    await open('Schedule and trials');
    expect(screen.getByTestId('schedule-summary')).toHaveAttribute(
      'data-zones',
      JSON.stringify([['trial-1', 'America/Chicago']])
    );
  });

  const scrollIntoView = vi.fn();
  beforeEach(() => {
    scrollIntoView.mockClear();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
  });

  it('shows the venue, share and club shows, with everything else one tap away', async () => {
    renderDetails();
    expect(screen.getByTestId('venue-map')).toBeInTheDocument();
    expect(screen.getByTestId('premium-download')).toHaveTextContent('show-1');
    expect(screen.getByTestId('share-event')).toBeInTheDocument();
    expect(screen.getByTestId('more-from-club')).toBeInTheDocument();
    expect(screen.queryByTestId('classes')).not.toBeInTheDocument();

    await open('Schedule and trials');
    expect(screen.getByTestId('schedule-summary')).toBeInTheDocument();
    expect(screen.getByTestId('trials')).toBeInTheDocument();

    await open('Judges and officials');
    expect(screen.getByTestId('show-officials')).toBeInTheDocument();
    expect(screen.getByTestId('judges-list')).toHaveTextContent('1 judges');

    await open('Refunds and withdrawals');
    expect(screen.getByTestId('withdrawal-policy')).toHaveTextContent('show-1');

    await open('Your show access');
    expect(screen.getByTestId('show-access-codes')).toHaveAttribute('data-can-load', 'true');
    expect(screen.getByTestId('show-access-codes')).toHaveAttribute('data-can-regenerate', 'false');
  });

  it('offers no access codes to a signed-out visitor', () => {
    renderDetails([], undefined, false);
    expect(screen.queryByRole('button', { name: 'Your show access' })).not.toBeInTheDocument();
  });

  it.each([
    ['Scent Work', 'true'],
    ['Agility', 'false'],
  ])('sets the ring column for a %s trial', async (trialType, hidden) => {
    renderDetails([{ id: 't1', trialType } as unknown as Trial]);
    await open('Classes');
    expect(screen.getByTestId('classes')).toHaveAttribute('data-hide-ring', hidden);
  });

  it.each([
    ['#classes', 'classes'],
    ['#trials', 'trials'],
  ])('opens and scrolls to the section the link names with %s', (hash, testId) => {
    renderDetails([], `/shows/show-1?tab=details${hash}`);
    expect(screen.getByTestId(testId)).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalled();
  });
});
