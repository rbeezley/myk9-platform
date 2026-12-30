// @vitest-environment node
/**
 * A payment that settles late on an expired payment link never puts the entry back. Its charge
 * goes to the refund queue (refund_requests + alert, human approval), like every other
 * paid-got-nothing case (MYK9-1001 for withdrawn offers; MYK9-3746 for every expired one).
 */
import { describe, expect, it } from 'vitest';
import { reconcileEntryPaymentRequest } from './entryPaymentReconcile';
import { reconcileEntryPaymentUpdateOutcome } from './entryPaymentUpdateReconcile';

describe('a late payment on a withdrawn offer goes to the refund queue', () => {
  // The withdrawal ends the entry 'not_accepted' (MYK9-3736) and expires the payment link; a
  // checkout that completes anyway finds the link 'expired', or still 'open' if it raced that step.
  it.each(['expired', 'open'])(
    'never stamps the entry and owes its fee back for approval (link %s)',
    linkStatus => {
      const plan = reconcileEntryPaymentRequest({
        linkStatus,
        sessionPaymentStatus: 'paid',
        expectedEntryIds: ['withdrawn-entry'],
        entries: [
          { id: 'withdrawn-entry', payment_status: 'pending', entry_status: 'not_accepted' },
        ],
        paymentIntentId: 'pi_late',
      });
      expect(plan.action).toBe('apply');
      expect(plan.patches).toEqual([]);
      expect(plan.inactiveEntryIds).toEqual(['withdrawn-entry']);

      const result = reconcileEntryPaymentUpdateOutcome({
        plannedPatchIds: plan.patches.map(patch => patch.id),
        updatedEntryIds: [],
        rereadNoOpEntries: [],
        initialMissingEntryIds: plan.missingEntryIds,
        initialInactiveEntryIds: plan.inactiveEntryIds,
        initialAlreadyPaidEntryIds: plan.alreadyPaidEntryIds,
        initialSameIntentPaidEntryIds: plan.sameIntentPaidEntryIds,
        paymentIntentId: 'pi_late',
        sessionAmountTotalCents: 4280,
        platformFeeRates: { percent: 7, flatCents: 0, minCents: 0 },
        entryFeesById: new Map([['withdrawn-entry', 4000]]),
      });

      expect(result.paidEntryIds).toEqual([]);
      expect(result.invalidEntryIds).toEqual(['withdrawn-entry']);
      expect(result.refundDecision).toEqual({
        action: 'refund',
        amountCents: 4000,
        reason: 'full_make_whole',
      });
    }
  );
});
