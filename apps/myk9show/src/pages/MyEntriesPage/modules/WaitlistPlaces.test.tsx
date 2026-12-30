import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { WaitListEntry } from '@/types/waitlist-types';
import { WAITLIST_CARD_PAUSED_MESSAGE } from '@/features/payments/cardPausedCopy';
import { WaitlistPlaces } from './WaitlistPlaces';
import { NeedsAttentionSection } from './NeedsAttentionSection';
import { useWaitlistActions } from './useWaitlistActions';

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

interface FakeMutation {
  mutate: ReturnType<typeof vi.fn>;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  variables: unknown;
}

function mutation(overrides: Partial<FakeMutation> = {}): FakeMutation {
  return {
    mutate: vi.fn(),
    isPending: false,
    isError: false,
    error: null,
    variables: undefined,
    ...overrides,
  };
}

interface HarnessProps {
  entries: WaitListEntry[];
  focusedOfferId?: string | null;
  startPayment?: FakeMutation;
  decline?: FakeMutation;
  withdraw?: FakeMutation;
  refetchWaitlistOffers?: () => Promise<void>;
  isLoading?: boolean;
}

/**
 * The page's wiring in miniature (MYK9-3294): one set of wait-list actions feeds Needs your
 * attention, which holds Review price and pay and Decline, and the wait-list places.
 */
function Harness({
  entries,
  focusedOfferId = null,
  startPayment = mutation(),
  decline = mutation(),
  withdraw = mutation(),
  refetchWaitlistOffers = vi.fn(async () => {}),
  isLoading = false,
}: HarnessProps) {
  const waitlist = { entries, startPayment, decline, withdraw, refetchWaitlistOffers };
  const actions = useWaitlistActions(
    waitlist as unknown as Parameters<typeof useWaitlistActions>[0],
    focusedOfferId,
    new URLSearchParams(),
    vi.fn()
  );
  return (
    <div>
      <NeedsAttentionSection
        orders={[]}
        now={actions.now}
        source="confirmed"
        waitlistEntries={entries}
        waitlistActions={actions}
      />
      {/* A reload unmounts the places, as the page's skeleton does. */}
      {!isLoading && <WaitlistPlaces places={entries} actions={actions} />}
    </div>
  );
}

function renderSection(overrides: Partial<HarnessProps> = {}) {
  const props: HarnessProps = {
    entries: [ACTIVE_OFFER],
    startPayment: mutation(),
    decline: mutation(),
    withdraw: mutation(),
    refetchWaitlistOffers: vi.fn(async () => {}),
    ...overrides,
  };
  return { ...render(<Harness {...props} />), props };
}

function paymentFailed(message: string, waitlistEntryId = 'offer-1'): FakeMutation {
  return mutation({
    isError: true,
    error: new Error(message),
    variables: { entryId: 'entry-1', waitlistEntryId },
  });
}

const attentionOffer = (dog: string) =>
  screen.getByRole('listitem', { name: new RegExp(`waitlist offer for ${dog}`, 'i') });

const declineButton = (dog: string) =>
  within(attentionOffer(dog)).getByRole('button', { name: /^Decline the spot for / });

describe('Wait-list offers: pay and decline in Needs your attention (MYK9-3294)', () => {
  // MYK9-3179 (C4): dog, class, show and trial day read in full, and the item says the
  // price comes before the payment.
  it('names the dog, class, show and trial day, and says the total comes before paying', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, trialDate: '2026-07-18' }] });

    const item = attentionOffer('scout');
    expect(item).toHaveTextContent('Spot offered: Scout in Novice Agility');
    expect(within(item).getByText(/Spot offered: Scout/)).not.toHaveClass('truncate');
    const place = screen.getByRole('region', { name: /waitlist offer for scout/i });
    expect(within(place).getByText('Scout')).not.toHaveClass('truncate');
    // The place sits in its show's row, so it names the class and the day, not the show.
    expect(place).toHaveTextContent('Scout: Novice Agility');
    expect(within(place).getByText('Sat, Jul 18, 2026')).toBeInTheDocument();
    expect(place).not.toHaveTextContent('Fall Trial');
    expect(item).toHaveTextContent('Fall Trial · Sat, Jul 18, 2026');
    expect(item).toHaveTextContent('You will see the total, with any online fees, before you pay.');
  });

  it('leaves the day out when the trial day is not known', () => {
    renderSection();
    expect(within(attentionOffer('scout')).getByText(/^Fall Trial$/)).toBeInTheDocument();
    const place = screen.getByRole('region', { name: /waitlist offer for scout/i });
    expect(place).toHaveTextContent(/^Scout: Novice AgilityClaim by /);
  });

  it('puts the one payment button and Decline in Needs your attention, none on the place', () => {
    renderSection();

    const pay = screen.getAllByRole('button', { name: /Review price and pay/ });
    expect(pay).toHaveLength(1);
    expect(attentionOffer('scout')).toContainElement(pay[0]!);
    expect(pay[0]).toHaveClass('min-h-[44px]');
    const place = screen.getByRole('region', { name: /waitlist offer for scout/i });
    expect(within(place).getByText('Spot offered')).toBeInTheDocument();
    expect(within(place).queryByRole('button')).not.toBeInTheDocument();
    expect(declineButton('scout')).toHaveClass('min-h-[44px]');
    expect(declineButton('scout')).toHaveAccessibleName(
      'Decline the spot for Scout, Novice Agility'
    );
    expect(place).toHaveTextContent(
      'Review price and pay, or decline, under Needs your attention near the top of this page.'
    );
  });

  it('starts payment for that offer from Needs your attention', () => {
    const startPayment = mutation();
    renderSection({ startPayment });
    fireEvent.click(screen.getByRole('button', { name: /Review price and pay for Scout/ }));
    expect(startPayment.mutate).toHaveBeenCalledWith({
      entryId: 'entry-1',
      waitlistEntryId: 'offer-1',
    });
  });

  it('keeps an active offer visible and exposes a calm retry after a payment-link failure', () => {
    const startPayment = paymentFailed('The network is unavailable.');
    renderSection({ startPayment });

    expect(attentionOffer('scout')).toHaveTextContent(
      'Your spot is still held. Please try payment again.'
    );
    const retry = screen.getByRole('button', {
      name: 'Try payment again for Scout, Novice Agility',
    });
    expect(retry).toHaveTextContent('Try payment again');
    expect(screen.queryByRole('button', { name: /Review price and pay/ })).not.toBeInTheDocument();
    fireEvent.click(retry);
    expect(startPayment.mutate).toHaveBeenCalledWith({
      entryId: 'entry-1',
      waitlistEntryId: 'offer-1',
    });
  });

  it('says card payment is paused, not "try again", when the club cannot take card payments', () => {
    renderSection({ startPayment: paymentFailed(WAITLIST_CARD_PAUSED_MESSAGE) });

    expect(screen.getByRole('status')).toHaveTextContent(WAITLIST_CARD_PAUSED_MESSAGE);
    expect(
      screen.getByRole('button', { name: 'Review price and pay for Scout, Novice Agility' })
    ).toHaveTextContent('Review price and pay');
    expect(screen.queryByText('Try payment again')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Your spot is still held. Please try payment again.')
    ).not.toBeInTheDocument();
  });

  it('names the button by what it shows while payment starts', () => {
    renderSection({
      startPayment: mutation({
        isPending: true,
        variables: { entryId: 'entry-1', waitlistEntryId: 'offer-1' },
      }),
    });
    expect(
      screen.getByRole('button', { name: 'Starting payment… for Scout, Novice Agility' })
    ).toBeDisabled();
  });

  it('shows retry state only on the offer whose payment failed', () => {
    renderSection({
      entries: [{ ...ACTIVE_OFFER }, { ...ACTIVE_OFFER, id: 'offer-2', dogName: 'Rally' }],
      startPayment: paymentFailed('The network is unavailable.'),
    });

    expect(attentionOffer('scout')).toHaveTextContent('Try payment again');
    expect(attentionOffer('rally')).toHaveTextContent('Review price and pay');
  });

  it('does not offer checkout for an expired offer, and lists nothing to attend to', () => {
    const startPayment = mutation();
    renderSection({
      startPayment,
      entries: [{ ...ACTIVE_OFFER, status: 'expired', offerExpiresAt: '2026-07-12T10:00:00.000Z' }],
    });

    expect(screen.getByText('This offer has expired.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Review price and pay/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('needs-attention')).not.toBeInTheDocument();
    for (const button of screen.queryAllByRole('button')) fireEvent.click(button);
    expect(startPayment.mutate).not.toHaveBeenCalled();
  });

  // MYK9-3782: an offer row is accepted only once its payment landed, so nothing is pending.
  it('says the payment was received for an accepted offer, not that it is being confirmed', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, status: 'accepted' }] });

    const place = screen.getByRole('region', { name: /waitlist offer for scout/i });
    expect(place).toHaveTextContent('Your payment for this spot was received.');
    expect(place).not.toHaveTextContent(/being confirmed|refresh/i);
    expect(screen.queryByRole('button', { name: /Review price and pay/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('needs-attention')).not.toBeInTheDocument();
  });

  it('lists an expiring online offer ahead of a mail-in offer, whatever the mail-in row carries', () => {
    renderSection({
      entries: [
        {
          ...ACTIVE_OFFER,
          id: 'offer-mail',
          dogName: 'Pilot',
          joinedVia: 'mail_in',
          offerExpiresAt: '2026-07-13T13:00:00.000Z',
        },
        { ...ACTIVE_OFFER, offerExpiresAt: '2026-07-14T10:00:00.000Z' },
      ],
    });
    const items = screen.getAllByTestId('attention-offer');
    expect(items.map(item => item.getAttribute('aria-label'))).toEqual([
      'Waitlist offer for Scout',
      'Waitlist offer for Pilot',
    ]);
  });

  it('lists a mail-in offer with what to do, and no online payment button', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, joinedVia: 'mail_in' }] });

    expect(attentionOffer('scout')).toHaveTextContent(
      'The club is holding this spot while awaiting your payment.'
    );
    expect(screen.queryByRole('button', { name: /Review price and pay/ })).not.toBeInTheDocument();
    // The club holds a mail-in spot; giving it up goes through the secretary.
    expect(screen.queryByRole('button', { name: /^Decline/ })).not.toBeInTheDocument();
  });

  it('cannot decline while the payment for that spot is starting', () => {
    renderSection({
      startPayment: mutation({
        isPending: true,
        variables: { entryId: 'entry-1', waitlistEntryId: 'offer-1' },
      }),
    });
    expect(declineButton('scout')).toBeDisabled();
  });

  it('revalidates rather than guessing when a device clock reaches an offered deadline', () => {
    const refetchWaitlistOffers = vi.fn(async () => {});
    renderSection({
      entries: [{ ...ACTIVE_OFFER, offerExpiresAt: '2026-07-12T10:00:00.000Z' }],
      refetchWaitlistOffers,
    });

    expect(attentionOffer('scout')).toHaveTextContent(
      'Checking whether this offer is still available.'
    );
    expect(screen.queryByRole('button', { name: /Review price and pay/ })).not.toBeInTheDocument();
    expect(refetchWaitlistOffers).toHaveBeenCalled();
  });

  it('keeps rechecking an elapsed offer until the server reports its terminal state', () => {
    const refetchWaitlistOffers = vi.fn(async () => {});
    const { props, rerender } = renderSection({
      entries: [{ ...ACTIVE_OFFER, offerExpiresAt: '2026-07-12T10:00:00.000Z' }],
      refetchWaitlistOffers,
    });

    vi.advanceTimersByTime(30_000);
    expect(refetchWaitlistOffers).toHaveBeenCalledTimes(2);

    rerender(
      <Harness
        {...props}
        entries={[
          { ...ACTIVE_OFFER, status: 'expired', offerExpiresAt: '2026-07-12T10:00:00.000Z' },
        ]}
      />
    );
    expect(screen.getByText('This offer has expired.')).toBeInTheDocument();
  });

  it('lands a deep-linked open offer on its Needs your attention item', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });

    renderSection({ focusedOfferId: 'offer-1' });

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(attentionOffer('scout')).toHaveFocus();
  });

  it('lands a deep-linked expired offer on the place that explains it', () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });

    renderSection({
      focusedOfferId: 'offer-1',
      entries: [{ ...ACTIVE_OFFER, status: 'expired' }],
    });

    expect(screen.getByRole('region', { name: /waitlist offer for scout/i })).toHaveFocus();
  });

  // MYK9-3328: a link opened at the deadline. Landing on the item while it is being
  // checked left the outcome below the fold when the item then went away.
  it('waits for a checked offer to settle, then lands on the place that explains it', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    const elapsed = { ...ACTIVE_OFFER, offerExpiresAt: '2026-07-12T10:00:00.000Z' };
    const { props, rerender } = renderSection({ focusedOfferId: 'offer-1', entries: [elapsed] });
    expect(scrollIntoView).not.toHaveBeenCalled();

    rerender(<Harness {...props} entries={[{ ...elapsed, status: 'expired' }]} />);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('region', { name: /waitlist offer for scout/i })).toHaveFocus();
  });

  it('lands a Decline on its place once the reloaded list shows the outcome', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    const other: WaitListEntry = {
      ...ACTIVE_OFFER,
      id: 'place-2',
      dogName: 'Rally',
      status: 'waiting',
      offerExpiresAt: null,
      promotedEntryId: null,
    };
    const decline = mutation();
    const { props, rerender } = renderSection({ decline, entries: [other, ACTIVE_OFFER] });

    fireEvent.click(declineButton('scout'));
    fireEvent.click(screen.getByRole('button', { name: 'Give up spot' }));
    expect(decline.mutate).toHaveBeenCalledWith('offer-1');

    // The action writes ?waitlistOffer=offer-1: no jump to the payment item at the top.
    rerender(<Harness {...props} focusedOfferId="offer-1" />);
    expect(scrollIntoView).not.toHaveBeenCalled();
    // The read reloads (skeleton), then pulls the declined row to the top.
    rerender(<Harness {...props} focusedOfferId="offer-1" isLoading />);
    expect(scrollIntoView).not.toHaveBeenCalled();
    rerender(
      <Harness
        {...props}
        focusedOfferId="offer-1"
        entries={[{ ...ACTIVE_OFFER, status: 'declined' }, other]}
      />
    );

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    const after = screen.getByRole('region', { name: /waitlist offer for scout/i });
    expect(after).toHaveFocus();
    expect(after).toHaveTextContent('You declined this spot.');
  });

  it('lands a failed Decline on the line in Needs your attention that says so', () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    const { props, rerender } = renderSection();

    fireEvent.click(declineButton('scout'));
    fireEvent.click(screen.getByRole('button', { name: 'Give up spot' }));
    rerender(
      <Harness
        {...props}
        focusedOfferId="offer-1"
        decline={mutation({
          isError: true,
          error: new Error('We could not decline this offer. Please try again.'),
          variables: 'offer-1',
        })}
      />
    );

    const after = within(attentionOffer('scout')).getByRole('status');
    expect(after).toHaveFocus();
    expect(after).toHaveTextContent('We could not decline this spot. Please try again.');
    expect(after).toHaveClass('focus:ring-2');
    expect(attentionOffer('scout')).not.toHaveFocus();
    // The link the action wrote is not an arriving link: no lasting highlight on the item.
    expect(attentionOffer('scout')).not.toHaveClass('ring-2');
  });

  it('lets a later link land when it supersedes a Decline still waiting on its outcome', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    const rally: WaitListEntry = { ...ACTIVE_OFFER, id: 'offer-2', dogName: 'Rally' };
    const { props, rerender } = renderSection({ entries: [ACTIVE_OFFER, rally] });

    fireEvent.click(declineButton('scout'));
    fireEvent.click(screen.getByRole('button', { name: 'Give up spot' }));
    rerender(<Harness {...props} focusedOfferId="offer-1" />);
    // The outcome never shows (the person moved on); a link to Rally's offer arrives.
    rerender(<Harness {...props} focusedOfferId="offer-2" />);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(attentionOffer('rally')).toHaveFocus();
  });

  it('lands again on an offer a link returns to after another offer', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    const rally: WaitListEntry = { ...ACTIVE_OFFER, id: 'offer-2', dogName: 'Rally' };
    const { props, rerender } = renderSection({
      entries: [ACTIVE_OFFER, rally],
      focusedOfferId: 'offer-1',
    });
    expect(attentionOffer('scout')).toHaveFocus();
    rerender(<Harness {...props} focusedOfferId="offer-2" />);
    expect(attentionOffer('rally')).toHaveFocus();
    rerender(<Harness {...props} focusedOfferId="offer-1" />);

    expect(scrollIntoView).toHaveBeenCalledTimes(3);
    expect(attentionOffer('scout')).toHaveFocus();
    expect(attentionOffer('scout')).toHaveClass('focus:ring-2');
  });

  it('lands again on an already-linked offer after acting on it, leaving and coming back', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    const rally: WaitListEntry = { ...ACTIVE_OFFER, id: 'offer-2', dogName: 'Rally' };
    const { props, rerender } = renderSection({
      entries: [ACTIVE_OFFER, rally],
      focusedOfferId: 'offer-1',
    });
    // Paying for the offer the link already names leaves the link unchanged.
    fireEvent.click(screen.getByRole('button', { name: /Review price and pay for Scout/ }));
    rerender(<Harness {...props} focusedOfferId="offer-2" />);
    rerender(<Harness {...props} focusedOfferId="offer-1" />);

    expect(scrollIntoView).toHaveBeenCalledTimes(3);
    expect(attentionOffer('scout')).toHaveFocus();
  });

  it('does not treat the link a payment wrote as an arriving link, after another link', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    const rally: WaitListEntry = {
      ...ACTIVE_OFFER,
      id: 'offer-2',
      dogName: 'Rally',
      promotedEntryId: 'entry-2',
    };
    const startPayment = mutation();
    const { props, rerender } = renderSection({
      entries: [ACTIVE_OFFER, rally],
      focusedOfferId: 'offer-2',
      startPayment,
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Review price and pay for Scout/ }));
    // The URL write commits a render later.
    rerender(<Harness {...props} focusedOfferId="offer-2" />);
    rerender(<Harness {...props} focusedOfferId="offer-1" />);

    expect(startPayment.mutate).toHaveBeenCalledWith({
      entryId: 'entry-1',
      waitlistEntryId: 'offer-1',
    });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('does not re-scroll the deep-linked offer after a waitlist refetch', () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });

    const { props, rerender } = renderSection({ focusedOfferId: 'offer-1' });
    rerender(<Harness {...props} entries={[{ ...ACTIVE_OFFER }]} />);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});

/** The deadline must read on the attention item AND on the place, each on its own. */
function expectDeadlineOnBothSurfaces(text: string) {
  expect(within(attentionOffer('scout')).getByText(text)).toBeInTheDocument();
  const place = screen.getByRole('region', { name: /waitlist offer for scout/i });
  expect(within(place).getByText(text)).toBeInTheDocument();
}

describe('Wait-list offer deadline as a clock time (MYK9-1002)', () => {
  it('names the deadline in the trial timezone', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, trialTimezone: 'America/Chicago' }] });

    expectDeadlineOnBothSurfaces('Claim by Tue, Jul 14, 5:00 AM CDT');
    expect(screen.queryByText(/Expires in/)).not.toBeInTheDocument();
  });

  it('falls back to New York when the trial timezone is missing or invalid', () => {
    const { unmount } = renderSection({ entries: [{ ...ACTIVE_OFFER }] });
    expectDeadlineOnBothSurfaces('Claim by Tue, Jul 14, 6:00 AM EDT');
    unmount();

    renderSection({ entries: [{ ...ACTIVE_OFFER, trialTimezone: 'Not/AZone' }] });
    expectDeadlineOnBothSurfaces('Claim by Tue, Jul 14, 6:00 AM EDT');
  });

  it('says the offer ends when it has no deadline', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, offerExpiresAt: null }] });

    expectDeadlineOnBothSurfaces('Claim it before the offer ends.');
  });
});

describe('Wait-list place, withdrawn offer (MYK9-1001)', () => {
  it('says the club withdrew the offer, never that the exhibitor declined it', () => {
    renderSection({ entries: [{ ...ACTIVE_OFFER, status: 'withdrawn' }] });

    expect(screen.getByText(/The club withdrew this offer/)).toBeInTheDocument();
    expect(screen.queryByText('You declined this spot.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pay/i })).not.toBeInTheDocument();
  });
});

describe('A waiting place (MYK9-3433 step 5)', () => {
  const WAITING: WaitListEntry = {
    ...ACTIVE_OFFER,
    status: 'waiting',
    position: 3,
    offeredAt: null,
    offerExpiresAt: null,
    promotedEntryId: null,
  };

  it('says the place in line and the class, and asks before leaving', () => {
    const withdraw = mutation();
    renderSection({ entries: [WAITING], withdraw });

    const place = screen.getByRole('region', { name: /waitlist offer for scout/i });
    expect(place).toHaveTextContent('Scout: #3 on the waitlist for Novice Agility');
    fireEvent.click(
      within(place).getByRole('button', { name: 'Leave the waitlist for Scout, Novice Agility' })
    );
    expect(withdraw.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Leave waitlist' }));
    expect(withdraw.mutate).toHaveBeenCalledWith('offer-1');
  });
});
