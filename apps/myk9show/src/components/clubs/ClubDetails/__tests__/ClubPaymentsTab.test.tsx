import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ClubPaymentsTab } from '../ClubPaymentsTab';

const viewer = vi.hoisted(() => ({ isThisClubsAdmin: true }));

vi.mock('@/features/payments/ClubPaymentsCard', () => ({
  ClubPaymentsCard: ({ clubId }: { clubId: string }) => (
    <div data-testid="club-payments-card">{clubId}</div>
  ),
}));

vi.mock('@/features/payments/useCanOpenClubPayments', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/payments/useCanOpenClubPayments')>()),
  useIsThisClubsAdmin: () => viewer.isThisClubsAdmin,
}));

beforeEach(() => {
  viewer.isThisClubsAdmin = true;
});

describe('ClubPaymentsTab', () => {
  it('shows the payments card scoped to the club', () => {
    render(<ClubPaymentsTab clubId="club-1" clubName="Test Club" />);

    expect(screen.getByTestId('club-payments-card')).toHaveTextContent('club-1');
  });

  // MYK9-229: the club admin is the one who fields "why is there a 7% fee?"
  // and who decides whether the club keeps using myK9Show.
  it('tells the club admin the club receives 100% of entry fees, with a link to the details', () => {
    render(<ClubPaymentsTab clubId="club-1" clubName="Test Club" />);

    expect(
      screen.getByText('How your club receives entry fees from shows run on myK9Show.')
    ).toBeInTheDocument();
    expect(screen.getByText(/Your club receives 100% of entry fees\./i)).toBeInTheDocument();
    expect(screen.getByText(/never deducted from your payout/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /how our fees work/i })).toHaveAttribute(
      'href',
      '/fees'
    );
  });

  // MYK9-2542: a site admin who is not this club's admin is never addressed as the club.
  it('speaks about the club in the third person to a viewer who is not its admin', () => {
    viewer.isThisClubsAdmin = false;
    const { container } = render(<ClubPaymentsTab clubId="club-1" clubName="Test Club" />);

    expect(
      screen.getByText('How this club receives entry fees from shows run on myK9Show.')
    ).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/your club/i);
    expect(screen.getByTestId('club-payments-card')).toHaveTextContent('club-1');
  });
});
