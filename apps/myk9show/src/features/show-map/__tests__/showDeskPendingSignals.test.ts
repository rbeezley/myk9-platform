import { describe, expect, it } from 'vitest';
import { buildShowMapTree } from '../showMapTree';
import { computeShowDeskPendingSignals } from '../showDeskPendingSignals';
import type { Show } from '@/types/show-types';
import type { SyncableTrial } from '@/store/trial-store-types';
import type { ShowMapClassInput } from '../showMapTypes';
import {
  classifyRawEntryAttention,
  matchesOperationalAttentionFilter,
} from '@/features/entry-operations/attentionClassification';
import { normalizeEntryManagementSearchParams } from '@/components/entries/management/entryManagementFilters';

const show = {
  id: 'show-1',
  name: 'Spring Trial',
  clubName: 'Calm Canine Club',
  organization: 'AKC',
  startDate: '2026-05-15',
  endDate: '2026-05-17',
} as Show;

const trial = {
  id: 'trial-1',
  showId: 'show-1',
  showName: 'Spring Trial',
  trialDate: '2026-05-15',
  trialNumber: '1',
  status: 'In Progress',
  _version: 1,
  _lastModified: new Date(),
  _lastModifiedBy: 'test',
  _syncStatus: 'synced',
} as SyncableTrial;

const activeClass: ShowMapClassInput = {
  id: 'class-active',
  trialId: 'trial-1',
  name: 'Interior Novice A',
  status: 'In Progress',
};

const completedClass: ShowMapClassInput = {
  id: 'class-complete',
  trialId: 'trial-1',
  name: 'Exterior Novice A',
  status: 'Completed',
};

// MYK9-1030: the judge's sign-off is recorded on the class.
const signedClass: ShowMapClassInput = {
  ...completedClass,
  judgeSignedOffAt: '2026-05-17T14:00:00Z',
};

function tree(
  entries: Array<Record<string, unknown>>,
  classes: ShowMapClassInput[] = [activeClass]
) {
  return buildShowMapTree({ show, trials: [trial], classes, entries });
}

describe('computeShowDeskPendingSignals', () => {
  it('returns no signals for a clean tree', () => {
    const t = tree([
      {
        id: 'e1',
        class_id: 'class-active',
        dog: { call_name: 'Bella' },
        entry_status: 'accepted',
        check_in_status: 'checked-in',
      },
    ]);
    expect(
      computeShowDeskPendingSignals({
        showId: 'show-1',
        tree: t,
        entries: [{ entry_status: 'accepted', check_in_status: 'checked-in' }],
      })
    ).toEqual([]);
  });

  it('emits a highest-priority signal for Entry Management pending-bucket entries', () => {
    const t = tree([
      {
        id: 'e1',
        class_id: 'class-active',
        dog: { call_name: 'Bella' },
        entry_status: 'submitted',
      },
      {
        id: 'e2',
        class_id: 'class-active',
        dog: { call_name: 'Coco' },
        entry_status: 'submitted',
      },
    ]);
    // Each test entry sets check_in_status: 'checked-in' so this assertion isolates
    // the review signal — missing/null check_in_status now legitimately counts as
    // waiting-for-check-in (see the null/undefined test below).
    const signals = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree: t,
      entries: [
        { entry_status: 'submitted', check_in_status: 'checked-in' },
        { entry_status: 'submitted', check_in_status: 'checked-in' },
        { entry_status: 'accepted', check_in_status: 'checked-in' },
      ],
    });
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({
      id: 'entries-waiting-review',
      count: 2,
      priority: 'highest',
    });
    expect(signals[0]?.label).toContain('Review 2 entries');
  });

  it('emits a high-priority signal when entries are waiting for check-in', () => {
    const t = tree([
      {
        id: 'e1',
        class_id: 'class-active',
        dog: { call_name: 'Bella' },
        entry_status: 'accepted',
        check_in_status: 'no-status',
      },
    ]);
    const signals = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree: t,
      entries: [{ entry_status: 'accepted', check_in_status: 'no-status' }],
    });
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({
      id: 'entries-waiting-checkin',
      count: 1,
      priority: 'high',
    });
    expect(signals[0]?.label).toContain('Check in 1 entry');
    // MYK9-1618: the chip keeps its count wording but names where it goes, and goes there
    // already filtered to entries not yet checked in.
    expect(signals[0]?.destinationName).toBe('Check-in desk');
    expect(signals[0]?.href).toBe(
      '/shows/show-1/entries?tab=exceptions&exception=check-in&checkin=pending'
    );
  });

  it('counts null and undefined check_in_status as waiting for accepted entries (real DB rows)', () => {
    // Regression: prior version only matched literal 'no-status', so brand-new DB
    // rows (where the gate steward hasn't touched the entry yet and the column is
    // null) were invisible to the chip. Normalize null/undefined/empty — but only
    // count entries that are already accepted into the run order.
    const t = tree([
      {
        id: 'e1',
        class_id: 'class-active',
        dog: { call_name: 'Bella' },
        entry_status: 'accepted',
      },
    ]);
    const signals = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree: t,
      entries: [
        { entry_status: 'accepted', check_in_status: null },
        { entry_status: 'accepted', check_in_status: undefined },
        { entry_status: 'accepted' }, // missing check-in field entirely
        { entry_status: 'confirmed', check_in_status: 'no-status' },
        { entry_status: 'accepted', check_in_status: 'checked-in' }, // does NOT count
      ],
    });
    const waiting = signals.find(s => s.id === 'entries-waiting-checkin');
    expect(waiting).toBeDefined();
    expect(waiting?.count).toBe(4);
  });

  it('does NOT count pre-acceptance entries (submitted/draft/pending) as waiting for check-in', () => {
    // Regression: submitted entries are already surfaced in waiting-for-review and
    // are not in the run order yet — they should not double-fire in the check-in
    // chip just because check_in_status is null.
    const t = tree([
      {
        id: 'e1',
        class_id: 'class-active',
        dog: { call_name: 'Bella' },
        entry_status: 'submitted',
      },
    ]);
    const signals = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree: t,
      entries: [
        { entry_status: 'submitted', check_in_status: null },
        { entry_status: 'submitted' },
        { entry_status: 'draft', check_in_status: 'no-status' },
        { entry_status: 'pending', check_in_status: null },
      ],
    });
    const waiting = signals.find(s => s.id === 'entries-waiting-checkin');
    expect(waiting).toBeUndefined();
    // Pre-acceptance entries still surface in the pending-bucket chip.
    const review = signals.find(s => s.id === 'entries-waiting-review');
    expect(review?.count).toBe(4);
  });

  it('MYK9-825/826: excludes entries whose class trial is not today from the check-in count', () => {
    // countEntriesWaitingCheckIn used to ignore trial date entirely, so the
    // chip could read positive for a FUTURE trial's not-yet-checked-in
    // entries even though checkInEligibility (which gates the roster's own
    // "Check in" control) already excludes anything that isn't today.
    const futureTrial = { ...trial, id: 'trial-2', trialDate: '2026-05-16' } as SyncableTrial;
    const futureClass: ShowMapClassInput = {
      id: 'class-future',
      trialId: 'trial-2',
      name: 'Interior Novice A',
      status: 'Scheduled',
    };
    const rawEntries = [
      {
        id: 'e1',
        class_id: 'class-active',
        entry_status: 'accepted',
        check_in_status: 'no-status',
      },
      {
        id: 'e2',
        class_id: 'class-future',
        entry_status: 'accepted',
        check_in_status: 'no-status',
      },
    ];
    const t = buildShowMapTree({
      show,
      trials: [trial, futureTrial],
      classes: [activeClass, futureClass],
      entries: rawEntries,
    });

    const signals = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree: t,
      entries: rawEntries,
      currentDate: new Date('2026-05-15T15:00:00.000Z'),
    });
    expect(signals.find(s => s.id === 'entries-waiting-checkin')?.count).toBe(1);

    // Sanity: with no "today" reference, the date gate is skipped entirely
    // (matches checkInEligibility's own no-currentDate behavior) and both
    // entries count.
    const signalsNoDate = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree: t,
      entries: rawEntries,
    });
    expect(signalsNoDate.find(s => s.id === 'entries-waiting-checkin')?.count).toBe(2);
  });

  it('MYK9-842: emits NO check-in signal (not just a zero count) when unchecked entries exist only on a future day', () => {
    // Regression: countEntriesWaitingCheckIn used to count every unchecked
    // entry regardless of trial date, so a multi-day show with entries only
    // on a future/setup day still rendered "Check in N entries" -- a signal
    // the roster's own checkInEligibility (gated on trial date) could never
    // actually clear. The chip must not exist at all in this case, not just
    // report a count of 0.
    const futureTrial = { ...trial, id: 'trial-2', trialDate: '2026-05-16' } as SyncableTrial;
    const futureClass: ShowMapClassInput = {
      id: 'class-future',
      trialId: 'trial-2',
      name: 'Interior Novice A',
      status: 'Scheduled',
    };
    const rawEntries = [
      {
        id: 'e1',
        class_id: 'class-future',
        entry_status: 'accepted',
        check_in_status: 'no-status',
      },
      {
        id: 'e2',
        class_id: 'class-future',
        entry_status: 'confirmed',
        check_in_status: null,
      },
    ];
    const t = buildShowMapTree({
      show,
      trials: [trial, futureTrial],
      classes: [activeClass, futureClass],
      entries: rawEntries,
    });

    const signals = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree: t,
      entries: rawEntries,
      currentDate: new Date('2026-05-15T15:00:00.000Z'),
    });

    expect(signals.find(s => s.id === 'entries-waiting-checkin')).toBeUndefined();
    expect(signals.some(s => s.id === 'entries-waiting-checkin')).toBe(false);
  });

  it("emits a signal when a class needs the judge's initials", () => {
    const t = tree(
      [
        {
          id: 'e1',
          class_id: 'class-complete',
          dog: { call_name: 'Bella' },
          entry_status: 'accepted',
          is_scored: true,
        },
      ],
      [completedClass]
    );
    const signals = computeShowDeskPendingSignals({ showId: 'show-1', tree: t, entries: [] });
    expect(signals.some(s => s.id === 'classes-needing-signature')).toBe(true);
  });

  it('emits results-pending-closeout when a class is signed but not submitted', () => {
    const t = tree(
      [
        {
          id: 'e1',
          class_id: 'class-complete',
          dog: { call_name: 'Bella' },
          entry_status: 'accepted',
          is_scored: true,
        },
      ],
      [signedClass]
    );
    const signals = computeShowDeskPendingSignals({ showId: 'show-1', tree: t, entries: [] });
    expect(signals.some(s => s.id === 'results-pending-closeout')).toBe(true);
  });

  it('orders signals by priority (highest → high → medium)', () => {
    const t = tree(
      [
        {
          id: 'e1',
          class_id: 'class-complete',
          dog: { call_name: 'Bella' },
          entry_status: 'accepted',
          is_scored: true,
        },
      ],
      [completedClass]
    );
    const signals = computeShowDeskPendingSignals({
      showId: 'show-1',
      tree: t,
      entries: [
        { entry_status: 'submitted' },
        { entry_status: 'accepted', check_in_status: 'no-status' },
      ],
    });
    expect(signals.map(s => s.priority)).toEqual(['highest', 'high', 'high']);
  });

  describe('route/count agreement', () => {
    it('waiting-review count matches the pending destination filter, hrefs round-trip, and non-actionable signals stay null', () => {
      const rawEntries = [
        { entry_status: 'submitted', check_in_status: 'checked-in' },
        { entry_status: 'pending', check_in_status: 'checked-in' },
        { entry_status: 'missing_info', check_in_status: 'checked-in' },
        { entry_status: 'accepted', check_in_status: 'checked-in', payment_status: 'paid' },
      ];
      const t = tree(
        rawEntries.map((e, i) => ({
          id: `e${i}`,
          class_id: 'class-active',
          dog: { call_name: `Dog${i}` },
          ...e,
        }))
      );
      const signals = computeShowDeskPendingSignals({
        showId: 'show-1',
        tree: t,
        entries: rawEntries,
      });

      const review = signals.find(s => s.id === 'entries-waiting-review');
      expect(review).toBeDefined();
      const destinationCount = rawEntries.filter(entry =>
        matchesOperationalAttentionFilter({ rawEntryStatus: entry.entry_status }, 'pending')
      ).length;
      expect(review?.count).toBe(destinationCount);
      expect(review?.href).toBeTruthy();

      const params = new URLSearchParams(review!.href!.split('?')[1]);
      const normalized = normalizeEntryManagementSearchParams(params);
      expect(normalized.attention).toBe('pending');
      expect(normalized.mode).toBe('review');
    });

    it('payment-due count matches accepted entries with pending effective payment status, and href round-trips', () => {
      const rawEntries = [
        { entry_status: 'accepted', check_in_status: 'checked-in', payment_status: 'pending' },
        { entry_status: 'accepted', check_in_status: 'checked-in', payment_status: 'paid_online' },
        { entry_status: 'submitted', check_in_status: 'checked-in', payment_status: 'pending' },
        {
          entry_status: 'accepted',
          check_in_status: 'checked-in',
          payment_status: 'pending',
          registration: { payment_status: 'pending' },
        },
        // MYK9-2725: a paid entry the server keeps paid under a part-paid form is covered.
        {
          entry_status: 'accepted',
          check_in_status: 'checked-in',
          payment_status: 'paid_online',
          registration: { payment_status: 'pending' },
        },
      ];
      const t = tree(
        rawEntries.map((e, i) => ({
          id: `e${i}`,
          class_id: 'class-active',
          dog: { call_name: `Dog${i}` },
          ...e,
        }))
      );
      const signals = computeShowDeskPendingSignals({
        showId: 'show-1',
        tree: t,
        entries: rawEntries,
      });

      const paymentDue = signals.find(s => s.id === 'entries-payment-due');
      expect(paymentDue).toBeDefined();
      // Same predicate the Entry Management payment filter uses.
      const destinationCount = rawEntries.filter(entry =>
        classifyRawEntryAttention(entry).includes('payment_due')
      ).length;
      expect(destinationCount).toBe(2);
      expect(paymentDue?.count).toBe(destinationCount);
      expect(paymentDue?.priority).toBe('high');
      expect(paymentDue?.href).toBeTruthy();

      const params = new URLSearchParams(paymentDue!.href!.split('?')[1]);
      const normalized = normalizeEntryManagementSearchParams(params);
      expect(normalized.attention).toBe('accepted');
      expect(normalized.payment).toBe('pending');
      expect(normalized.mode).toBe('review');
    });

    describe('payment-due counts forms that still owe (MYK9-2724)', () => {
      // Add entry + Cash received on a $60 form holding $30: the server cascade stamps every
      // entry on the form pending, though the form owes $30 once.
      // enrollments.total_amount is CENTS; paid_amount is DOLLARS.
      const form = (
        paidDollars: number,
        totalCents = 6000
      ): Record<string, unknown> & { id: string } => ({
        id: 'form-1',
        total_amount: totalCents,
        paid_amount: paidDollars,
        card_covered_cents: 0,
        refund_amount: null,
        payment_status: 'pending',
      });
      const entryOn = (id: string, registration: { id: string }) => ({
        id,
        class_id: 'class-active',
        registration_id: registration.id,
        entry_status: 'accepted',
        check_in_status: 'checked-in',
        payment_status: 'pending',
        registration,
      });
      const signalFor = (rawEntries: Array<Record<string, unknown>>) =>
        computeShowDeskPendingSignals({
          showId: 'show-1',
          tree: tree(rawEntries.map(e => ({ ...e, dog: { call_name: String(e.id) } }))),
          entries: rawEntries,
        }).find(s => s.id === 'entries-payment-due');

      it('counts one payment for a part-paid form with two pending entries', () => {
        const reg = form(30);
        const signal = signalFor([entryOn('e1', reg), entryOn('e2', reg)]);
        expect(signal?.count).toBe(1);
        expect(signal?.label).toBe('Resolve 1 payment');
      });

      it('counts nothing when the money received covers the form', () => {
        const reg = form(60);
        expect(signalFor([entryOn('e1', reg), entryOn('e2', reg)])).toBeUndefined();
      });

      it('counts card money toward the form and nets refunds out of desk money', () => {
        const card = { ...form(30), card_covered_cents: 3000 };
        expect(signalFor([entryOn('e1', card), entryOn('e2', card)])).toBeUndefined();
        const refunded = { ...form(60), refund_amount: 30 };
        expect(signalFor([entryOn('e1', refunded)])?.count).toBe(1);
      });

      it('counts a move-up destination under its source order, as the Entries list groups it', () => {
        const order = (id: string, extra: Record<string, unknown> = {}) => ({
          id,
          class_id: 'class-active',
          stripe_payment_intent_id: 'pi_1',
          entry_status: 'accepted',
          check_in_status: 'checked-in',
          payment_status: 'pending',
          ...extra,
        });
        const signal = signalFor([
          order('e1'),
          order('e2'),
          order('e3', { stripe_payment_intent_id: null, moved_from_entry_id: 'e2' }),
        ]);
        expect(signal?.count).toBe(1);
      });

      it('counts each owing form once', () => {
        const a = form(0);
        const b = { ...form(30), id: 'form-2' };
        expect(signalFor([entryOn('e1', a), entryOn('e2', a), entryOn('e3', b)])?.count).toBe(2);
      });
    });

    it('check-in count matches accepted/confirmed entries not yet checked in, and href opens the Check-in desk filtered to not checked in (MYK9-1690)', () => {
      const rawEntries = [
        { entry_status: 'accepted', check_in_status: null },
        { entry_status: 'confirmed' },
        { entry_status: 'accepted', check_in_status: 'checked-in' },
        // multi-class enrollment: two rows for the same underlying entry both count.
        { entry_status: 'accepted', check_in_status: 'no-status' },
      ];
      const t = tree(
        rawEntries.map((e, i) => ({
          id: `e${i}`,
          class_id: 'class-active',
          dog: { call_name: `Dog${i}` },
          ...e,
        }))
      );
      const signals = computeShowDeskPendingSignals({
        showId: 'show-1',
        tree: t,
        entries: rawEntries,
      });

      const checkIn = signals.find(s => s.id === 'entries-waiting-checkin');
      expect(checkIn).toBeDefined();
      expect(checkIn?.count).toBe(3);
      expect(checkIn?.href).toBeTruthy();

      expect(checkIn!.href).toBe(
        '/shows/show-1/entries?tab=exceptions&exception=check-in&checkin=pending'
      );
    });

    it('excludes terminal/pulled entries from waiting-review and payment-due counts', () => {
      const rawEntries = [
        { entry_status: 'scratched', check_in_status: 'checked-in', payment_status: 'pending' },
        { entry_status: 'cancelled', check_in_status: 'checked-in', payment_status: 'pending' },
        { entry_status: 'completed', check_in_status: 'checked-in', payment_status: 'pending' },
      ];
      const t = tree(
        rawEntries.map((e, i) => ({
          id: `e${i}`,
          class_id: 'class-active',
          dog: { call_name: `Dog${i}` },
          ...e,
        }))
      );
      const signals = computeShowDeskPendingSignals({
        showId: 'show-1',
        tree: t,
        entries: rawEntries,
      });

      expect(signals.find(s => s.id === 'entries-waiting-review')).toBeUndefined();
      expect(signals.find(s => s.id === 'entries-payment-due')).toBeUndefined();
    });

    it('classes-needing-signature and results-pending-closeout open the Finish the show list (MYK9-1727, MYK9-1945)', () => {
      const entries = [
        {
          id: 'e1',
          class_id: 'class-complete',
          dog: { call_name: 'Bella' },
          entry_status: 'accepted',
          is_scored: true,
        },
      ];
      const needing = computeShowDeskPendingSignals({
        showId: 'show-1',
        tree: tree(entries, [completedClass]),
        entries: [],
      });
      expect(needing.find(s => s.id === 'classes-needing-signature')).toMatchObject({
        href: '/shows/show-1/results#finish-the-show',
        destinationName: 'Finish',
      });
      const closeout = computeShowDeskPendingSignals({
        showId: 'show-1',
        tree: tree(entries, [signedClass]),
        entries: [],
      });
      expect(closeout.find(s => s.id === 'results-pending-closeout')).toMatchObject({
        href: '/shows/show-1/results#finish-the-show',
        destinationName: 'Finish',
      });
    });

    it('yields no fabricated signals or counts for an empty/partial entries array (pure-function loading behavior)', () => {
      const t = tree([], []);
      const signals = computeShowDeskPendingSignals({ showId: 'show-1', tree: t, entries: [] });
      expect(signals).toEqual([]);
    });

    it('every actionable signal carries a show scope matching the input showId', () => {
      const t = tree([
        {
          id: 'e1',
          class_id: 'class-active',
          dog: { call_name: 'Bella' },
          entry_status: 'submitted',
        },
      ]);
      const signals = computeShowDeskPendingSignals({
        showId: 'show-42',
        tree: t,
        entries: [{ entry_status: 'submitted', check_in_status: 'checked-in' }],
      });
      expect(signals.length).toBeGreaterThan(0);
      for (const signal of signals) {
        expect(signal.scope).toEqual({ kind: 'show', showId: 'show-42' });
      }
      expect(signals[0]?.href).toContain('/shows/show-42/entries');
    });
  });
});
