/**
 * MYK9-2099: one count of refunds to decide. The Show Desk pill, the Pulls menu row and the Pulls
 * list read `findEntryRefundsToDecide` / `isPullsListEntry`, so the pill's count is the number of
 * rows on the list that still need a decision.
 */
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { buildEntryListTools } from '@/components/entries/management/entryManagementViews';
import { PullManagementTab } from '@/components/entries/PullManagementTab';
import { computeShowDeskPendingSignals } from '@/features/show-map/showDeskPendingSignals';
import { payoutDayText } from '@/features/show-map/showDeskWaitingSignals';
import type { ShowMapTree } from '@/features/show-map/showMapTypes';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { findEntryRefundsToDecide, isDeskPaidUnrefunded, isPullsListEntry } from '..';

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));

const tree = { nodesById: {}, rootIds: [], diagnostics: [] } as unknown as ShowMapTree;

function entry(id: string, over: Partial<EntryManagementEntry> = {}): EntryManagementEntry {
  return {
    id,
    registrationId: `reg-${id}`,
    entryNumber: id,
    showId: 'show-1',
    dogId: `dog-${id}`,
    dogName: id,
    ownerName: 'Owner',
    ownerEmail: '',
    handlerName: 'Handler',
    classes: [{ id, classId: 'c1', name: 'Novice', number: '1', fee: 25, status: 'entered' }],
    totalFee: 25,
    paidAmount: 25,
    entryStatus: EntryStatus.ACCEPTED,
    rawEntryStatus: 'confirmed',
    rawPaymentStatus: 'paid',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'online',
    refundAmount: null,
    refundedAt: null,
    // The server's card verdict (entries.card_paid): a card signup is card-paid unless a fixture
    // says how else it was paid (Codex 4933 r2: Pulls offers Stripe only on that verdict).
    cardPaid: 'paymentMethod' in over ? over.paymentMethod === 'online' : true,
    refundDecision: null,
    pullTiming: null,
    submittedAt: new Date(2026, 6, 1),
    lastUpdated: new Date(2026, 6, 1),
    ...over,
  };
}

const entries: EntryManagementEntry[] = [
  entry('Pulled', { rawEntryStatus: 'scratched', entryStatus: EntryStatus.SCRATCHED }),
  entry('Withdrawn', { rawEntryStatus: 'withdrawn', withdrawalReasonCode: 'in_season' }),
  entry('Removed', { rawEntryStatus: 'withdrawn' }),
  entry('Absent', { rawEntryStatus: 'absent' }),
  // Decided: a denied pull stays on the list (it is the exhibitor's act) but is not counted.
  entry('Denied', {
    rawEntryStatus: 'scratched',
    entryStatus: EntryStatus.SCRATCHED,
    refundDecision: 'denied',
  }),
  // Decided: a denied removal and a refunded no-show leave the list and the count.
  entry('RemovedDenied', { rawEntryStatus: 'withdrawn', refundDecision: 'denied' }),
  entry('AbsentRefunded', { rawEntryStatus: 'absent', refundAmount: 25 }),
  // MYK9-2683: paid at the desk. Not a refund to decide (no card payment to refund or deny), but
  // listed until a refund is recorded on its form, whatever the removal. An entry's own column is
  // the coarse 'paid' (entries.payment_status has no paid_by_check); the form carries the method.
  entry('RemovedCheck', {
    rawEntryStatus: 'withdrawn',
    rawPaymentStatus: 'paid',
    paymentStatus: PaymentStatus.PAID_BY_CHECK,
    paymentMethod: 'check',
  }),
  entry('AbsentCash', {
    rawEntryStatus: 'absent',
    rawPaymentStatus: 'paid',
    paymentStatus: PaymentStatus.PAID_BY_CASH,
    paymentMethod: 'cash',
  }),
  // Codex review on #4740: the generic `paid` maps to PAID_ONLINE; the recorded method is the
  // channel, so these are desk-paid too.
  entry('RemovedCheckGenericPaid', {
    rawEntryStatus: 'withdrawn',
    rawPaymentStatus: 'paid',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'check',
  }),
  entry('AbsentCashGenericPaid', {
    rawEntryStatus: 'absent',
    rawPaymentStatus: 'paid',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'cash',
  }),
  // A desk refund recorded on the form: decided, off the list. The form's refund cascade stamps
  // the entry itself refunded (MYK9-773); MYK9-2736 reads a still-paid entry under a refunded
  // form as the sibling of a one-class refund, so the fixture carries the entry's own status.
  entry('AbsentCashRefunded', {
    rawEntryStatus: 'absent',
    rawPaymentStatus: 'refunded',
    paymentStatus: PaymentStatus.REFUNDED,
    enrollmentPaymentStatus: PaymentStatus.REFUNDED,
    paymentMethod: 'cash',
  }),
  // MYK9-2736: "No refund" recorded for a desk-paid class. A secretary removal leaves the list;
  // an exhibitor pull stays, showing the decision, like a card row.
  entry('RemovedCheckDenied', {
    rawEntryStatus: 'withdrawn',
    rawPaymentStatus: 'paid',
    paymentStatus: PaymentStatus.PAID_BY_CHECK,
    paymentMethod: 'check',
    refundDecision: 'denied',
  }),
  entry('PulledCashDenied', {
    rawEntryStatus: 'scratched',
    entryStatus: EntryStatus.SCRATCHED,
    rawPaymentStatus: 'paid',
    paymentStatus: PaymentStatus.PAID_BY_CASH,
    paymentMethod: 'cash',
    refundDecision: 'denied',
  }),
  // Unpaid: no money, nothing to decide or record.
  entry('RemovedUnpaid', {
    rawEntryStatus: 'withdrawn',
    rawPaymentStatus: 'pending',
    paymentStatus: PaymentStatus.PENDING,
    paymentMethod: null,
  }),
  entry('RunningCheck', {
    rawPaymentStatus: 'paid_by_check',
    paymentStatus: PaymentStatus.PAID_BY_CHECK,
    paymentMethod: 'check',
  }),
  entry('Running'),
];

describe('refunds to decide: the pill, the menu and the Pulls list agree (MYK9-2099)', () => {
  it('counts every undecided paid-online removal and drops the denied and refunded ones', () => {
    const list = findEntryRefundsToDecide(entries);
    expect(list.rows.map(row => [row.entry.id, row.removal])).toEqual([
      ['Pulled', 'pulled'],
      ['Withdrawn', 'withdrawn'],
      ['Removed', 'removed'],
      ['Absent', 'absent'],
    ]);
    expect(list.count).toBe(4);
  });

  it('lists every row it counts, plus the decided exhibitor pull and the desk-paid removals', () => {
    const listed = entries.filter(isPullsListEntry).map(row => row.id);
    expect(listed).toEqual([
      'Pulled',
      'Withdrawn',
      'Removed',
      'Absent',
      'Denied',
      'RemovedCheck',
      'AbsentCash',
      'RemovedCheckGenericPaid',
      'AbsentCashGenericPaid',
      'PulledCashDenied',
    ]);
    for (const row of findEntryRefundsToDecide(entries).rows) {
      expect(listed).toContain(row.entry.id);
    }
  });

  it('the pill count equals the Pulls rows needing a decision, and opens Pulls', () => {
    const count = findEntryRefundsToDecide(entries).count;
    const [pill] = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree,
      entries: [],
      currentDate: new Date('2026-11-17T15:00:00Z'),
      waiting: {
        heldEntries: undefined,
        waitlist: null,
        refundsToDecide: { count, payoutDate: '2026-11-19' },
      },
    });
    expect(pill?.id).toBe('refunds-to-decide');
    expect(pill?.label).toBe('4 refunds to decide before the payout (as early as Thursday)');
    expect(pill?.href).toContain('exception=pulls');
    expect(pill?.destinationName).toBe('Pulls');

    render(<PullManagementTab processedEntries={entries.filter(isPullsListEntry)} />);
    const denyButtons = screen.getAllByRole('button', { name: /deny refund/i });
    // A row needing a decision is one whose Deny refund is not already the saved answer.
    const undecided = denyButtons.filter(button => button.getAttribute('aria-pressed') !== 'true');
    expect(undecided).toHaveLength(pill?.count ?? -1);
    // MYK9-2683: a removal or no-show makes no refund promise the premium does not make.
    expect(screen.getAllByText(/^Removed by the secretary$/)).toHaveLength(3);
    // Three no-show summaries, plus the dog whose name is "Absent".
    expect(screen.getAllByText(/^Absent$/)).toHaveLength(4);
    expect(screen.queryByText(/refund at the club's discretion/)).not.toBeInTheDocument();
    // MYK9-2683 / 2736: a desk-paid row offers its own one-class Record refund and No refund,
    // never a Stripe action, and does not link to the entry form, whose refund is form-wide.
    expect(screen.getAllByRole('button', { name: 'Record refund' })).toHaveLength(4);
    expect(screen.getAllByRole('button', { name: 'No refund' })).toHaveLength(4);
    expect(screen.queryByRole('link', { name: /entry form/i })).not.toBeInTheDocument();
  });

  it('the Pulls menu row carries the same count', () => {
    const tools = buildEntryListTools('show-1', {
      pulls: findEntryRefundsToDecide(entries).count,
      moveUps: undefined,
      registrationNeeded: undefined,
      waitlist: undefined,
    });
    expect(tools.find(tool => tool.id === 'entry-list-pulls')?.attentionLabel).toBe('4 entries');
  });

  it('shows no pill when nothing is to decide', () => {
    const signals = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree,
      entries: [],
      waiting: {
        heldEntries: undefined,
        waitlist: null,
        refundsToDecide: { count: 0, payoutDate: '2026-11-19' },
      },
    });
    expect(signals.find(signal => signal.id === 'refunds-to-decide')).toBeUndefined();
  });
});

describe('payoutDayText', () => {
  const now = new Date('2026-11-17T15:00:00Z');
  // MYK9-2172: the day is when the payout becomes eligible (the brake or a club's bank account can
  // keep it waiting), so it is only ever named as the earliest, never as the day it goes.
  it('names the earliest payout day within a week, its date beyond, and nothing once it has passed', () => {
    expect(payoutDayText('2026-11-17', now)).toBe(' before the payout (as early as today)');
    expect(payoutDayText('2026-11-19', now)).toBe(' before the payout (as early as Thursday)');
    expect(payoutDayText('2026-11-30', now)).toBe(' before the payout (as early as Nov 30)');
    expect(payoutDayText('2026-11-16', now)).toBe('');
    expect(payoutDayText(null, now)).toBe('');
  });

  // 9 pm Wednesday in Chicago is already Thursday in UTC. The show's calendar says the Thursday
  // payout is tomorrow, not today.
  it("reads today on the show's calendar across UTC midnight", () => {
    const wednesdayEvening = new Date('2026-11-19T03:00:00Z');
    expect(payoutDayText('2026-11-19', wednesdayEvening, 'America/Chicago')).toBe(
      ' before the payout (as early as Thursday)'
    );
    expect(payoutDayText('2026-11-19', wednesdayEvening, 'UTC')).toBe(
      ' before the payout (as early as today)'
    );
  });
});

describe('isDeskPaidUnrefunded (MYK9-2683)', () => {
  it('trusts a check or cash settlement over the method chosen at signup', () => {
    const settledInCash = entry('desk-1', {
      paymentMethod: 'check',
      paymentStatus: PaymentStatus.PAID_BY_CASH,
    });
    const cardSignupPaidAtDesk = entry('desk-2', {
      paymentMethod: 'credit_card',
      paymentStatus: PaymentStatus.PAID_BY_CHECK,
    });
    expect(isDeskPaidUnrefunded(settledInCash)).toBe(true);
    expect(isDeskPaidUnrefunded(cardSignupPaidAtDesk)).toBe(true);
  });

  it("reads the entry's own columns and the server's card verdict, not the signup method", () => {
    const check = entry('desk-3', {
      paymentMethod: 'check',
      paymentStatus: PaymentStatus.PAID_ONLINE,
    });
    // A card signup the server says was not card money (paid at the desk) is a desk row; one the
    // server says was paid by card is not, whatever was chosen at signup.
    const cardSignupDeskMoney = entry('desk-4', { paymentMethod: 'credit_card' });
    const card = entry('desk-5', { paymentMethod: 'credit_card', cardPaid: true });
    expect(isDeskPaidUnrefunded(check)).toBe(true);
    expect(isDeskPaidUnrefunded(cardSignupDeskMoney)).toBe(true);
    expect(isDeskPaidUnrefunded(card)).toBe(false);
  });

  it('keeps a sibling a desk row after a class on its form is refunded, and refuses what the server refuses', () => {
    // Codex 4877 r2: the sibling's own status stays 'paid' when the form turns Partial Refund.
    const sibling = (over: Partial<EntryManagementEntry>) =>
      entry('desk-6', {
        paymentMethod: null,
        rawPaymentStatus: 'paid',
        paymentStatus: PaymentStatus.PAID_ONLINE,
        enrollmentPaymentStatus: PaymentStatus.PARTIAL_REFUND,
        ...over,
      });
    expect(isDeskPaidUnrefunded(sibling({}))).toBe(true);
    expect(isDeskPaidUnrefunded(sibling({ cardPaid: true }))).toBe(false);
    expect(isDeskPaidUnrefunded(sibling({ rawPaymentStatus: 'refunded' }))).toBe(false);
    expect(isDeskPaidUnrefunded(sibling({ rawPaymentStatus: 'pending' }))).toBe(false);
    expect(isDeskPaidUnrefunded(sibling({ comped: true }))).toBe(false);
    expect(isDeskPaidUnrefunded(sibling({ refundDecision: 'denied' }))).toBe(false);
  });
});
