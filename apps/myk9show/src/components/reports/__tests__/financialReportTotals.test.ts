import { describe, expect, it } from 'vitest';
import {
  calculateFinancialReportTotals,
  getFinancialPaymentLabel,
  isEntryIncludedInFinancialReport,
} from '../financialReportTotals';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { classifyEntryAttention } from '@/features/entry-operations/attentionClassification';
import type { ReportEntry } from '@/lib/reports/types';

function entry(overrides: Partial<ReportEntry>): ReportEntry {
  return {
    id: overrides.id ?? 'entry-1',
    armband: '101',
    runOrder: 1,
    callName: 'Buddy',
    breed: 'Lab',
    handler: 'Jane Mitchell',
    registrationNumber: null,
    checkInStatus: null,
    section: null,
    isScored: false,
    resultText: null,
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    entryStatus: 'accepted',
    entryFee: 50,
    paymentStatus: PaymentStatus.PAID_BY_CHECK,
    paymentMethod: 'check',
    ...overrides,
  };
}

describe('financialReportTotals', () => {
  /**
   * MYK9-639, from the finding's own measurement: one dog, entered once, $35
   * paid by check, then moved up.
   *
   * After the restructure the two rows are NOT interchangeable. The superseded
   * source still holds the money — the destination is created money-neutral and
   * only carries `movedFromEntryId` back to it — so a reader that counts the
   * destination's own figures reports $0 and one that counts both reports $70.
   */
  const MOVED_UP_PAIR: ReportEntry[] = [
    entry({
      id: 'source-moved',
      entryStatus: 'moved',
      entryFee: 35,
      paymentStatus: PaymentStatus.PAID_BY_CHECK,
      paymentMethod: 'check',
    }),
    entry({
      id: 'destination',
      entryStatus: 'confirmed',
      entryFee: 0,
      paymentStatus: PaymentStatus.PENDING,
      paymentMethod: undefined,
      movedFromEntryId: 'source-moved',
    }),
  ];

  it('counts a move-up as ONE entry at the amount paid, with no Waived/Comped line (MYK9-639)', () => {
    const totals = calculateFinancialReportTotals(MOVED_UP_PAIR);

    expect(totals.summary.count).toBe(1);
    expect(totals.summary.gross).toBe(35);
    expect(totals.summary.collected).toBe(35);
    expect(totals.summary.waived).toBe(0);
    expect(totals.summary.outstanding).toBe(0);
    expect(totals.summary.netRetained).toBe(35);
    expect(totals.lines.map(line => line.entry.id)).toEqual(['destination']);
    // The line is the RUN (the destination class) but the money and the method
    // are the root's — so the secretary reconciling against the cheque sees
    // "Check", not "Pending" and not "Waived/Comped".
    expect(totals.paymentBreakdown.map(bucket => bucket.label)).toEqual(['Check']);
    expect(totals.unresolvedMoneyRoots).toEqual([]);
  });

  it("reports the ROOT's payment status on a moved-up line, not the destination's own pending (MYK9-639)", () => {
    // The 2026-10-21 controlled replay: every paid move-up printed Status =
    // Pending while the summary said $35 collected. The destination row is
    // money-neutral BY DESIGN, so a reader of its own payment_status always
    // sees pending; the status that belongs on the line is the root's.
    const totals = calculateFinancialReportTotals(MOVED_UP_PAIR);

    expect(totals.lines.map(line => line.paymentStatus)).toEqual([PaymentStatus.PAID_BY_CHECK]);
  });

  it('follows the status of a DOUBLE move-up to the original payment (MYK9-639)', () => {
    const totals = calculateFinancialReportTotals([
      entry({ id: 'a', entryStatus: 'moved', entryFee: 35, paymentStatus: 'paid' }),
      entry({
        id: 'b',
        entryStatus: 'moved',
        entryFee: 0,
        paymentStatus: PaymentStatus.PENDING,
        movedFromEntryId: 'a',
      }),
      entry({
        id: 'c',
        entryStatus: 'confirmed',
        entryFee: 0,
        paymentStatus: PaymentStatus.PENDING,
        movedFromEntryId: 'b',
      }),
    ]);

    expect(totals.lines.map(line => [line.entry.id, line.paymentStatus])).toEqual([['c', 'paid']]);
  });

  it("applies the shared entry-vs-order precedence to the line's status (MYK9-495)", () => {
    // An order's `paid` cannot vouch for an entry still `pending`; the line's
    // status must agree with its own outstanding figure.
    const totals = calculateFinancialReportTotals([
      entry({
        id: 'pending-under-paid-order',
        entryFee: 30,
        paymentStatus: PaymentStatus.PENDING,
        enrollmentPaymentStatus: PaymentStatus.PAID_ONLINE,
        paymentMethod: '',
      }),
    ]);

    expect(totals.lines[0].paymentStatus).toBe(PaymentStatus.PENDING);
    expect(totals.lines[0].outstanding).toBe(30);
  });

  it('follows a DOUBLE move-up to the original payment (MYK9-639)', () => {
    const totals = calculateFinancialReportTotals([
      entry({ id: 'a', entryStatus: 'moved', entryFee: 35 }),
      entry({ id: 'b', entryStatus: 'moved', entryFee: 0, movedFromEntryId: 'a' }),
      entry({ id: 'c', entryStatus: 'confirmed', entryFee: 0, movedFromEntryId: 'b' }),
    ]);

    expect(totals.summary.count).toBe(1);
    expect(totals.summary.collected).toBe(35);
    expect(totals.lines.map(line => line.entry.id)).toEqual(['c']);
  });

  it('SURFACES a money root outside the report scope instead of printing $0', () => {
    // A trial-scoped report whose move-up source sits in another trial. Silence
    // here would drop a real $35 off a club's reconciliation.
    const totals = calculateFinancialReportTotals([
      entry({
        id: 'destination',
        entryStatus: 'confirmed',
        entryFee: 0,
        movedFromEntryId: 'elsewhere',
      }),
    ]);

    expect(totals.unresolvedMoneyRoots).toEqual([
      { entryId: 'destination', problem: 'missing-link' },
    ]);
  });

  it('surfaces an orphaned superseded row even though it is not counted', () => {
    const totals = calculateFinancialReportTotals([
      entry({
        id: 'orphaned-source',
        entryStatus: 'moved',
        entryFee: 35,
        paymentStatus: PaymentStatus.PAID_BY_CHECK,
      }),
    ]);

    expect(totals.lines).toEqual([]);
    expect(totals.unresolvedMoneyRoots).toEqual([
      { entryId: 'orphaned-source', problem: 'orphaned-supersession' },
    ]);
  });

  it('keeps a refund recorded on the ROOT visible through the move, and after it is reversed', () => {
    // The scenario the copy-forward shape could not survive: the exhibitor is
    // refunded while the dog sits in the destination class. The refund lives on
    // the entry that holds the Stripe intent — the source — so it reaches the
    // report through the live descendant...
    const moved = calculateFinancialReportTotals([
      entry({
        id: 'source-moved',
        entryStatus: 'moved',
        entryFee: 35,
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 35,
      }),
      entry({
        id: 'destination',
        entryStatus: 'confirmed',
        entryFee: 0,
        paymentStatus: PaymentStatus.PENDING,
        movedFromEntryId: 'source-moved',
      }),
    ]);
    expect(moved.summary.count).toBe(1);
    expect(moved.summary.refunded).toBe(35);
    expect(moved.summary.netRetained).toBe(0);

    // ...and after Move back, the source is live again and still holds it. The
    // reverse writes no money at all, so nothing can be lost in the round trip.
    const reversed = calculateFinancialReportTotals([
      entry({
        id: 'source-moved',
        entryStatus: 'confirmed',
        entryFee: 35,
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 35,
      }),
    ]);
    expect(reversed.summary.count).toBe(1);
    expect(reversed.summary.refunded).toBe(35);
    expect(reversed.summary.netRetained).toBe(0);
  });

  it('excludes the superseded source of a move-up from the current report (MYK9-639)', () => {
    expect(isEntryIncludedInFinancialReport(entry({ entryStatus: 'moved' }))).toBe(false);
  });

  it('normalizes current and legacy payment labels', () => {
    expect(getFinancialPaymentLabel(entry({ paymentStatus: PaymentStatus.PAID_BY_CHECK }))).toBe(
      'Check'
    );
    expect(
      getFinancialPaymentLabel(
        entry({ paymentStatus: PaymentStatus.PAID_BY_CASH, paymentMethod: 'cash' })
      )
    ).toBe('Cash');
    // F18: a bare 'paid' with no recorded method used to read "Online". It describes
    // 1,228 staging rows that record no method at all, and it is the one claim a
    // secretary reconciling cheques against a Stripe payout must not be handed.
    // #1222's own goal was "separate entry lifecycle status from payment status";
    // this fallback was a leftover of the conflation it set out to remove.
    expect(getFinancialPaymentLabel(entry({ paymentStatus: 'paid', paymentMethod: '' }))).toBe(
      'Paid'
    );
    expect(
      getFinancialPaymentLabel(entry({ paymentStatus: 'paid', paymentMethod: 'secretary_paid' }))
    ).toBe('Secretary Paid');
    expect(getFinancialPaymentLabel(entry({ paymentStatus: PaymentStatus.WAIVED }))).toBe(
      'Free entry'
    );
  });

  it('calculates club closeout totals across payment states', () => {
    const totals = calculateFinancialReportTotals([
      entry({
        id: 'check',
        entryFee: 50,
        discountAmount: 5,
        paymentStatus: PaymentStatus.PAID_BY_CHECK,
        paymentMethod: 'check',
        trialNumber: '1',
      }),
      entry({
        id: 'cash',
        entryFee: 30,
        paymentStatus: PaymentStatus.PAID_BY_CASH,
        paymentMethod: 'cash',
        trialNumber: '1',
      }),
      entry({
        id: 'pending',
        entryFee: 40,
        paymentStatus: PaymentStatus.PENDING,
        paymentMethod: '',
        trialNumber: '2',
      }),
      entry({
        id: 'waived',
        entryFee: 25,
        paymentStatus: PaymentStatus.WAIVED,
        comped: true,
        trialNumber: '2',
      }),
      entry({
        id: 'partial',
        entryFee: 60,
        paymentStatus: PaymentStatus.PARTIAL_REFUND,
        refundAmount: 20,
        paymentMethod: 'credit_card',
        trialNumber: '2',
      }),
      entry({
        id: 'refunded',
        entryFee: 35,
        paymentStatus: PaymentStatus.REFUNDED,
        paymentMethod: 'credit_card',
        trialNumber: '2',
      }),
      entry({
        id: 'not-accepted',
        entryStatus: 'not_accepted',
        entryFee: 99,
        paymentStatus: PaymentStatus.PENDING,
      }),
    ]);

    expect(totals.summary).toMatchObject({
      count: 6,
      gross: 240,
      discount: 5,
      waived: 25,
      collected: 170,
      refunded: 55,
      outstanding: 40,
      netRetained: 115,
    });
    expect(totals.paymentBreakdown.map(bucket => bucket.label)).toEqual([
      'Cash',
      'Check',
      'Free entry',
      'Partial Refund',
      'Pending',
      'Refunded',
    ]);
  });

  it('leaves an entry row still pending outstanding, whatever its order says (MYK9-495)', () => {
    const totals = calculateFinancialReportTotals([
      entry({
        id: 'mail-in-check',
        entryFee: 45,
        paymentStatus: PaymentStatus.PENDING,
        paymentMethod: 'check',
        enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
      }),
    ]);

    // `enrollments` is one row per (show, handler), reused by every later
    // submission, so its `paid_by_check` cannot vouch for this entry — and the
    // submit RPC already stamps entries `paid` for the order-level payment
    // methods that genuinely are settled up front.
    expect(totals.summary).toMatchObject({
      count: 1,
      gross: 45,
      collected: 0,
      outstanding: 45,
    });
  });

  it('agrees with the attention list when the ORDER is the unpaid side (MYK9-495)', () => {
    // The report and the secretary's attention list read one rule
    // (`@/utils/effectivePaymentStatus`), so they never disagree about an entry.
    const unpaid = {
      paymentStatus: PaymentStatus.PENDING,
      enrollmentPaymentStatus: PaymentStatus.PENDING,
    };
    const unpaidTotals = calculateFinancialReportTotals([
      entry({ id: 'order-pending', entryFee: 50, paymentMethod: 'check', ...unpaid }),
    ]);
    expect(unpaidTotals.summary).toMatchObject({ collected: 0, outstanding: 50 });
    expect(classifyEntryAttention({ entryStatus: EntryStatus.ACCEPTED, ...unpaid })).toEqual([
      'payment_due',
    ]);

    // MYK9-2725: an entry the server keeps paid under a part-paid form is covered by the
    // form's desk money: both read it settled.
    const covered = {
      paymentStatus: PaymentStatus.PAID_BY_CHECK,
      enrollmentPaymentStatus: PaymentStatus.PENDING,
    };
    const coveredTotals = calculateFinancialReportTotals([
      entry({ id: 'covered', entryFee: 50, paymentMethod: 'check', ...covered }),
    ]);
    expect(coveredTotals.summary).toMatchObject({ collected: 50, outstanding: 0 });
    expect(classifyEntryAttention({ entryStatus: EntryStatus.ACCEPTED, ...covered })).toEqual([]);
  });

  it('keeps entry-level refunds authoritative over enrollment payment status', () => {
    const totals = calculateFinancialReportTotals([
      entry({
        id: 'entry-refunded-after-check',
        entryFee: 45,
        paymentStatus: PaymentStatus.REFUNDED,
        refundAmount: 45,
        paymentMethod: 'check',
        enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
      }),
    ]);

    expect(totals.summary).toMatchObject({
      count: 1,
      gross: 45,
      collected: 45,
      refunded: 45,
      outstanding: 0,
      netRetained: 0,
    });
    expect(totals.paymentBreakdown.map(bucket => bucket.label)).toEqual(['Refunded']);
  });
});

describe('financialReportTotals: card_paid (MYK9-1637)', () => {
  const reopened = {
    paymentStatus: PaymentStatus.PAID_ONLINE,
    enrollmentPaymentStatus: PaymentStatus.PENDING,
    paymentMethod: 'online',
    entryFee: 50,
  };

  it('counts a card-paid entry as collected under a reopened order', () => {
    const totals = calculateFinancialReportTotals([entry({ ...reopened, cardPaid: true })]);
    expect(totals.summary.collected).toBe(50);
    expect(totals.summary.outstanding).toBe(0);
  });

  it('reads a paid entry that is not card-paid as covered by the desk money (MYK9-2725)', () => {
    // The server keeps a non-card entry paid under a pending form only while the form's
    // desk money covers it; an uncovered one is pending and reads outstanding.
    const covered = calculateFinancialReportTotals([entry(reopened)]);
    expect(covered.summary.collected).toBe(50);
    expect(covered.summary.outstanding).toBe(0);
    const uncovered = calculateFinancialReportTotals([
      entry({ ...reopened, paymentStatus: PaymentStatus.PENDING }),
    ]);
    expect(uncovered.summary.collected).toBe(0);
    expect(uncovered.summary.outstanding).toBe(50);
  });
});

describe('trial breakdown label', () => {
  it('prints the trial date as a US calendar date, never raw ISO', () => {
    const totals = calculateFinancialReportTotals([
      entry({ trialName: 'Trial 1', trialNumber: '1', trialDate: '2027-01-07' }),
    ]);
    expect(totals.trialBreakdown.map(bucket => bucket.label)).toEqual(['Trial 1 (1/7/2027)']);
  });
});

describe('trial breakdown order', () => {
  it('sorts same-named trials by calendar date, not by the printed text', () => {
    const totals = calculateFinancialReportTotals([
      entry({ id: 'a', trialName: 'Trial 1', trialNumber: '1', trialDate: '2027-01-10' }),
      entry({ id: 'b', trialName: 'Trial 1', trialNumber: '1', trialDate: '2027-01-09' }),
    ]);
    expect(totals.trialBreakdown.map(bucket => bucket.label)).toEqual([
      'Trial 1 (1/9/2027)',
      'Trial 1 (1/10/2027)',
    ]);
  });

  it('sorts Trial 1 before Trial 10 whatever their dates', () => {
    const totals = calculateFinancialReportTotals([
      entry({ id: 'a', trialName: 'Trial 10', trialNumber: '10', trialDate: '2027-01-09' }),
      entry({ id: 'b', trialName: 'Trial 1', trialNumber: '1', trialDate: '2027-01-10' }),
    ]);
    expect(totals.trialBreakdown.map(bucket => bucket.label)).toEqual([
      'Trial 1 (1/10/2027)',
      'Trial 10 (1/9/2027)',
    ]);
  });
});

// MYK9-2708 (owner decision, option 1): the printed report is what a secretary
// counts the cash box against, so a pulled or withdrawn entry's money stays in
// the totals while the dog leaves the entry count.
describe('money from pulled and withdrawn entries (MYK9-2708)', () => {
  const CASH_BOX: ReportEntry[] = [
    entry({
      id: 'current-cash',
      entryFee: 30,
      paymentStatus: PaymentStatus.PAID_BY_CASH,
      paymentMethod: 'cash',
    }),
    entry({
      id: 'pulled-check',
      entryStatus: 'scratched',
      entryFee: 30,
      paymentStatus: PaymentStatus.PAID_BY_CHECK,
      paymentMethod: 'check',
    }),
    entry({
      id: 'withdrawn-check',
      entryStatus: 'withdrawn',
      entryFee: 30,
      paymentStatus: PaymentStatus.PAID_BY_CHECK,
      paymentMethod: 'check',
    }),
    entry({
      id: 'withdrawn-refunded',
      entryStatus: 'withdrawn',
      entryFee: 30,
      paymentStatus: PaymentStatus.REFUNDED,
      paymentMethod: 'online',
      refundAmount: 30,
    }),
    entry({
      id: 'withdrawn-unpaid',
      entryStatus: 'withdrawn',
      entryFee: 30,
      paymentStatus: PaymentStatus.PENDING,
      paymentMethod: undefined,
    }),
  ];

  it('counts only the current entry but keeps every dollar actually taken and refunded', () => {
    const totals = calculateFinancialReportTotals(CASH_BOX);

    expect(totals.summary.count).toBe(1);
    expect(totals.summary.collected).toBe(120);
    expect(totals.summary.refunded).toBe(30);
    expect(totals.summary.outstanding).toBe(0);
    expect(totals.summary.netRetained).toBe(90);
  });

  it('puts the pulled and withdrawn checks in the Check group and the refund in its own group', () => {
    const byLabel = new Map(
      calculateFinancialReportTotals(CASH_BOX).paymentBreakdown.map(b => [b.label, b])
    );

    expect(byLabel.get('Check')).toMatchObject({ count: 0, collected: 60, netRetained: 60 });
    expect(byLabel.get('Cash')).toMatchObject({ count: 1, collected: 30, netRetained: 30 });
    expect(byLabel.get('Refunded')).toMatchObject({ collected: 30, refunded: 30, netRetained: 0 });
  });

  it('lists the money-carrying lines, marked as not counted, and leaves out an unpaid withdrawal', () => {
    const lines = calculateFinancialReportTotals(CASH_BOX).lines;

    expect(lines.map(line => [line.entry.id, line.countsAsEntry])).toEqual([
      ['current-cash', true],
      ['pulled-check', false],
      ['withdrawn-check', false],
      ['withdrawn-refunded', false],
    ]);
  });
});

// MYK9-2708 review: a desk refund lives on the entry form, and the server's
// cascade marks the form's desk-paid entries 'refunded' with no amount, even
// an unpaid one, and leaves them so after a later payment. Such a status cannot
// say what a pulled or withdrawn dog kept, so the line stays off, as before.
describe('pulled and withdrawn lines whose status came from the form (MYK9-2708)', () => {
  const cascaded = (overrides: Partial<ReportEntry>) =>
    entry({ entryFee: 30, paymentStatus: 'refunded', paymentMethod: 'check', ...overrides });

  it('leaves off a withdrawn dog refunded at the desk while its form is part refunded', () => {
    const totals = calculateFinancialReportTotals([
      cascaded({
        id: 'w',
        entryStatus: 'withdrawn',
        enrollmentPaymentStatus: PaymentStatus.PARTIAL_REFUND,
      }),
      cascaded({ id: 'b', enrollmentPaymentStatus: PaymentStatus.PARTIAL_REFUND }),
    ]);
    expect(totals.lines.map(line => line.entry.id)).toEqual(['b']);
  });

  it('prints no phantom refund after the form is paid again', () => {
    const totals = calculateFinancialReportTotals([
      cascaded({
        id: 'w',
        entryStatus: 'withdrawn',
        enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
      }),
    ]);
    expect(totals.lines).toEqual([]);
    expect(totals.summary).toMatchObject({ collected: 0, refunded: 0, netRetained: 0 });
  });

  it('still prints a withdrawn dog refunded through Stripe, which carries its own amount', () => {
    const totals = calculateFinancialReportTotals([
      cascaded({
        id: 'w',
        entryStatus: 'withdrawn',
        paymentMethod: 'credit_card',
        refundAmount: 30,
      }),
    ]);
    expect(totals.summary).toMatchObject({ count: 0, collected: 30, refunded: 30, netRetained: 0 });
  });
});
