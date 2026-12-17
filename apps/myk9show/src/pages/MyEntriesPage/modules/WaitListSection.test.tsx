import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { WaitListEntry } from '@/types/waitlist-types';
import { WAITLIST_CARD_PAUSED_MESSAGE } from '@/features/payments/cardPausedCopy';
import { WaitListSection } from './WaitListSection';

const ACTIVE_OFFER: WaitListEntry = {
  id: 'offer-1',
  classId: 'class-1',
  className: 'Novice Agility',
  showName: 'Fall Trial',
  exhibitorId: 'exhibitor-1',
  exhibitorName: 'Ada Handler',
  dogId: 'dog-1',
  dogName: 'Scout',
  handlerId: null,
  position: 1,
  status: 'offered',
  joinedVia: 'online',
  offeredAt: '2026-07-13T10:00:00.000Z',
  offerExpiresAt: '2026-07-14T10:00:00.000Z',
  promotedEntryId: 'entry-1',
  createdAt: '2026-07-01T10:00:00.000Z',
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-07-13T12:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

function renderSection(overrides: Partial<React.ComponentProps<typeof WaitListSection>> = {}) {
  const props: React.ComponentProps<typeof WaitListSection> = {
    entries: [ACTIVE_OFFER],
    isLoading: false,
    onWithdraw: vi.fn(),
    isWithdrawing: false,
    onStartPayment: vi.fn(),
    onDecline: vi.fn(),
    payingEntryId: null,
    decliningOfferId: null,
    paymentError: null,
    paymentErrorOfferId: null,
    declineError: null,
    declineErrorOfferId: null,
    focusedOfferId: null,
    onOfferDeadlineElapsed: vi.fn(),
    ...overrides,
  };
  return { ...render(<WaitListSection {...props} />), props };
}

describe('WaitListSection offered payment recovery', () => {
  // MYK9-3179 (C4): dog, class, show and trial day read in full, and the button says the
  // price comes before the payment.
  it('names the dog, class, show and trial day, and says the total comes before paying', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, trialDate: '2026-07-18' }] });

    expect(screen.getByText('Scout')).not.toHaveClass('truncate');
    expect(screen.getByText('Novice Agility')).toBeInTheDocument();
    expect(screen.getByText(/Fall Trial/)).toHaveTextContent('Fall Trial · Sat, Jul 18, 2026');
    expect(
      screen.getByText('You will see the total, with any online fees, before you pay.')
    ).toBeInTheDocument();
  });

  it('leaves the day out when the trial day is not known', () => {
    renderSection();
    expect(screen.getByText(/Fall Trial/)).toHaveTextContent(/^Fall Trial$/);
  });

  it('keeps payment and decline on the existing offer row with touch-sized controls', () => {
    renderSection();

    expect(screen.getByText('Spot offered')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review price and pay' })).toHaveClass(
      'min-h-[44px]'
    );
    expect(screen.getByRole('button', { name: 'Decline' })).toHaveClass('min-h-[44px]');
  });

  it('keeps an active offer visible and exposes a calm retry after a payment-link failure', async () => {
    const { props } = renderSection({
      paymentError: 'The network is unavailable.',
      paymentErrorOfferId: 'offer-1',
    });

    expect(
      screen.getByText('Your spot is still held. Please try payment again.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try payment again' }));
    expect(props.onStartPayment).toHaveBeenCalledWith('entry-1', 'offer-1');
  });

  it('says card payment is paused, not "try again", when the club cannot take card payments', () => {
    renderSection({
      paymentError: WAITLIST_CARD_PAUSED_MESSAGE,
      paymentErrorOfferId: 'offer-1',
    });

    expect(screen.getByRole('status')).toHaveTextContent(WAITLIST_CARD_PAUSED_MESSAGE);
    expect(screen.getByRole('button', { name: 'Review price and pay' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try payment again' })).not.toBeInTheDocument();
    expect(
      screen.queryByText('Your spot is still held. Please try payment again.')
    ).not.toBeInTheDocument();
  });

  it('shows retry state only on the offer whose payment failed', () => {
    renderSection({
      entries: [{ ...ACTIVE_OFFER }, { ...ACTIVE_OFFER, id: 'offer-2', dogName: 'Rally' }],
      paymentError: 'The network is unavailable.',
      paymentErrorOfferId: 'offer-1',
    });

    expect(screen.getByRole('region', { name: /waitlist offer for scout/i })).toHaveTextContent(
      'Try payment again'
    );
    expect(screen.getByRole('region', { name: /waitlist offer for rally/i })).toHaveTextContent(
      'Review price and pay'
    );
  });

  it('does not start checkout for an expired offer', () => {
    const { props } = renderSection({
      entries: [{ ...ACTIVE_OFFER, status: 'expired', offerExpiresAt: '2026-07-12T10:00:00.000Z' }],
    });

    expect(screen.getByText('This offer has expired.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review price and pay' })).not.toBeInTheDocument();
    expect(props.onStartPayment).not.toHaveBeenCalled();
  });

  it('revalidates rather than guessing when a device clock reaches an offered deadline', () => {
    const { props } = renderSection({
      entries: [{ ...ACTIVE_OFFER, offerExpiresAt: '2026-07-12T10:00:00.000Z' }],
    });

    expect(screen.getByText('Checking whether this offer is still available.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review price and pay' })).not.toBeInTheDocument();
    expect(props.onOfferDeadlineElapsed).toHaveBeenCalled();
  });

  it('keeps rechecking an elapsed offer until the server reports its terminal state', () => {
    const { props, rerender } = renderSection({
      entries: [{ ...ACTIVE_OFFER, offerExpiresAt: '2026-07-12T10:00:00.000Z' }],
    });

    vi.advanceTimersByTime(30_000);
    expect(props.onOfferDeadlineElapsed).toHaveBeenCalledTimes(2);

    rerender(
      <WaitListSection
        {...props}
        entries={[
          { ...ACTIVE_OFFER, status: 'expired', offerExpiresAt: '2026-07-12T10:00:00.000Z' },
        ]}
      />
    );
    expect(screen.getByText('This offer has expired.')).toBeInTheDocument();
  });

  it('focuses the deep-linked offer without exposing any other row', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });

    renderSection({ focusedOfferId: 'offer-1' });

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(screen.getByRole('region', { name: /waitlist offer for scout/i })).toHaveFocus();
  });

  it('does not re-scroll the deep-linked offer after a waitlist refetch', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });

    const { props, rerender } = renderSection({ focusedOfferId: 'offer-1' });
    rerender(<WaitListSection {...props} entries={[{ ...ACTIVE_OFFER }]} />);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});

describe('WaitListSection offer deadline as a clock time (MYK9-1002)', () => {
  it('names the deadline in the trial timezone', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, trialTimezone: 'America/Chicago' }] });

    expect(screen.getByText('Claim by Tue, Jul 14, 5:00 AM CDT')).toBeInTheDocument();
    expect(screen.queryByText(/Expires in/)).not.toBeInTheDocument();
  });

  it('falls back to New York when the trial timezone is missing or invalid', () => {
    const { unmount } = renderSection({ entries: [{ ...ACTIVE_OFFER }] });
    expect(screen.getByText('Claim by Tue, Jul 14, 6:00 AM EDT')).toBeInTheDocument();
    unmount();

    renderSection({ entries: [{ ...ACTIVE_OFFER, trialTimezone: 'Not/AZone' }] });
    expect(screen.getByText('Claim by Tue, Jul 14, 6:00 AM EDT')).toBeInTheDocument();
  });

  it('says the offer ends when it has no deadline', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, offerExpiresAt: null }] });

    expect(screen.getByText('Claim it before the offer ends.')).toBeInTheDocument();
  });
});

describe('WaitListSection withdrawn offer (MYK9-1001)', () => {
  it('says the club withdrew the offer, never that the exhibitor declined it', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, status: 'withdrawn' }] });

    expect(screen.getByText(/The club withdrew this offer/)).toBeInTheDocument();
    expect(screen.queryByText('You declined this spot.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pay/i })).not.toBeInTheDocument();
  });
});
