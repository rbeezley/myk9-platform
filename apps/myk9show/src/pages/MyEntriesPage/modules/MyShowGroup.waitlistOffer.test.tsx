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
import { MyShowCards } from '@/test/fixtures/myShowCards';
import type { EntryClass, MyEntry } from './my-entries-types';

vi.mock('@/features/payments/useMyPayments', () => ({ useMyPayments: () => ({ data: [] }) }));

function renderOffer(paymentStatus: PaymentStatus, extraClasses: EntryClass[] = []) {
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
    <MyShowCards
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
