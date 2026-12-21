/**
 * An open wait-list offer's unpaid entry listed on My Shows with no wait-list
 * card to stand in for it (MYK9-2816): offline, a failed wait-list read, or a
 * co-owner. The row must read as payment needed, never as paid or under review.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { render } from '@/test/utils/testUtils';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import type React from 'react';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import type { WaitListEntry } from '@/types/waitlist-types';
import { MyShowsList } from './MyShowsList';
import type { EntryClass, MyEntry } from './my-entries-types';
import { WaitlistOfferRowsProvider } from './WaitlistOfferRowsProvider';
import type { WaitlistActions } from './useWaitlistActions';
import { chooseClassOption, optionsButtonName } from './classDoor.testHelpers';

vi.mock('@/features/payments/useMyPayments', () => ({ useMyPayments: () => ({ data: [] }) }));

function renderOffer(
  paymentStatus: PaymentStatus,
  extraClasses: EntryClass[] = [],
  wrap: (children: React.ReactElement) => React.ReactElement = children => children
) {
  const rows: MyEntry[] = [
    makeRow({
      id: 'e-offer',
      showId: 'show-flint',
      showName: 'Flint Hills Fall Classic',
      showDate: day('2026-11-14'),
      showEndDate: day('2026-11-15'),
      dogId: 'dog-willow',
      dogName: 'Willow',
      entryStatus: EntryStatus.PENDING,
      paymentStatus,
      classes: [
        makeClass({
          id: 'c-offer',
          trialDate: day('2026-11-14'),
          entryStatus: EntryStatus.PENDING,
          paymentStatus,
          isOpenWaitlistOffer: true,
        }),
        ...extraClasses,
      ],
    }),
  ];
  return render(
    wrap(
      <MyShowsList
        filteredEntries={toOrders(rows)}
        source="confirmed"
        seenResultReleaseKeys={new Set<string>()}
        now={NOW}
        onCheckInDay={vi.fn()}
        onOpenCheckIn={vi.fn()}
        onOpenEdit={vi.fn()}
        onOpenReceipts={vi.fn()}
        onLeaveClass={vi.fn()}
      />
    )
  );
}

describe.each([PaymentStatus.PENDING, PaymentStatus.PAID_ONLINE])(
  'an open wait-list offer with no wait-list card (payment %s)',
  paymentStatus => {
    it('reads as payment needed, never Paid or Pending review', () => {
      renderOffer(paymentStatus);
      expect(screen.getAllByText('Payment needed').length).toBeGreaterThan(0);
      expect(screen.queryByText('Paid')).not.toBeInTheDocument();
      expect(screen.queryByText('Pending review')).not.toBeInTheDocument();
      expect(
        screen.queryByText('The show secretary is reviewing this entry.')
      ).not.toBeInTheDocument();
    });

    it('does not offer Pull or withdraw', () => {
      renderOffer(paymentStatus);
      expect(screen.queryByRole('button', { name: /Pull or withdraw/ })).not.toBeInTheDocument();
    });
  }
);

describe('a dog with an open wait-list offer and an ordinary entry awaiting review', () => {
  it('keeps the review note and chip, since the dog is not only an offer', () => {
    renderOffer(PaymentStatus.PENDING, [
      makeClass({
        id: 'c-ordinary',
        classId: 'class-2',
        name: 'Interior Novice A',
        trialDate: day('2026-11-14'),
        entryStatus: EntryStatus.PENDING,
        paymentStatus: PaymentStatus.PAID_ONLINE,
      }),
    ]);
    expect(screen.getByText('Pending review')).toBeInTheDocument();
    expect(screen.getByText('The show secretary is reviewing this entry.')).toBeInTheDocument();
  });
});

// MYK9-3294: with its wait-list place loaded, the offer is this class row, and Decline lives in the
// row's Options menu (payment stays in Needs your attention).
describe('an open wait-list offer carried by its show card', () => {
  const offer: WaitListEntry = {
    id: 'place-offer',
    classId: 'class-1',
    className: 'Interior Novice',
    showName: 'Flint Hills Fall Classic',
    exhibitorId: 'ex-1',
    exhibitorName: 'Ada',
    dogId: 'dog-willow',
    dogName: 'Willow',
    handlerId: null,
    position: 1,
    status: 'offered',
    joinedVia: 'online',
    offeredAt: '2026-11-01T10:00:00.000Z',
    offerExpiresAt: '2999-01-01T10:00:00.000Z',
    promotedEntryId: 'c-offer',
    createdAt: '2026-10-01T10:00:00.000Z',
  };
  const actions = (overrides: Partial<WaitlistActions> = {}): WaitlistActions => ({
    now: new Date(NOW),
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
    ...overrides,
  });
  const renderCarried = (waitlistActions: WaitlistActions, carried: WaitListEntry = offer) =>
    renderOffer(PaymentStatus.PENDING, [], children => (
      <WaitlistOfferRowsProvider
        offersByEntryId={new Map([['c-offer', carried]])}
        actions={waitlistActions}
      >
        {children}
      </WaitlistOfferRowsProvider>
    ));

  it('declines from the row Options menu, only after the exhibitor confirms', async () => {
    const waitlistActions = actions();
    renderCarried(waitlistActions);

    await chooseClassOption(
      userEvent.setup(),
      screen.getByRole('button', { name: optionsButtonName('Willow') }),
      /^Decline this spot: Willow/
    );
    expect(waitlistActions.onDecline).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Give up spot' }));
    expect(waitlistActions.onDecline).toHaveBeenCalledWith('place-offer');
    expect(screen.queryByRole('button', { name: /Review price and pay/ })).not.toBeInTheDocument();
  });

  it('offers no Decline for a mail-in offer, which the club holds', async () => {
    renderCarried(actions(), { ...offer, joinedVia: 'mail_in' });
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: optionsButtonName('Willow') }));
    expect(screen.queryByRole('menuitem', { name: /^Decline this spot/ })).not.toBeInTheDocument();
  });

  it('cannot decline while the payment for this spot is starting', async () => {
    renderCarried(actions({ payingEntryId: 'c-offer' }));
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: optionsButtonName('Willow') }));
    expect(
      await screen.findByRole('menuitem', { name: /^Decline this spot: Willow/ })
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('says on the row when declining failed, where the landing can find it', () => {
    renderCarried(
      actions({
        declineError: 'We could not decline this offer.',
        declineErrorOfferId: 'place-offer',
      })
    );
    const line = screen.getByText('We could not decline this spot. Please try again.');
    expect(line).toHaveAttribute('data-waitlist-place', 'place-offer');
  });
});
