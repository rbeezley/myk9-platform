import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Show } from '@/types/show-types';
import { ExhibitorShowInfoTab } from '../ExhibitorShowInfoTab';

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
vi.mock('@/components/shows/overview/QuickInfoCards', () => ({
  QuickInfoCards: ({ showLocation }: { showLocation?: boolean }) => (
    <div data-testid="entry-facts" data-location={String(showLocation)} />
  ),
}));

const assignedJudges = [{ judgeId: 'j1', judgeName: 'Judge One', assignedDate: '2026-03-21' }];

function renderInfo(isAuthenticated = true) {
  return render(
    <MemoryRouter initialEntries={['/shows/show-1?tab=info']}>
      <ExhibitorShowInfoTab
        show={{ id: 'show-1', name: 'Show', assignedJudges } as unknown as Show}
        isAuthenticated={isAuthenticated}
        judges={assignedJudges}
      />
    </MemoryRouter>
  );
}

const open = (name: string) => userEvent.setup().click(screen.getByRole('button', { name }));

describe('ExhibitorShowInfoTab', () => {
  it('shows venue, premium, entry facts and sharing, with the rest one tap away', async () => {
    renderInfo();
    expect(screen.getByTestId('venue-map')).toBeInTheDocument();
    expect(screen.getByTestId('premium-download')).toHaveTextContent('show-1');
    // The venue card names the place, so the facts do not repeat it.
    expect(screen.getByTestId('entry-facts')).toHaveAttribute('data-location', 'false');
    expect(screen.getByTestId('share-event')).toBeInTheDocument();
    expect(screen.getByTestId('more-from-club')).toBeInTheDocument();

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
    renderInfo(false);
    expect(screen.queryByRole('button', { name: 'Your show access' })).not.toBeInTheDocument();
  });
});
