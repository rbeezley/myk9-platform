// @vitest-environment node
/**
 * MYK9-1001 (Codex round 7 on #2772, owner decision 2026-10-05): a payment that
 * settles late on an expired payment link revives the promoted entry ONLY when
 * its offer simply ran out of time. A late payment on an offer the club
 * WITHDREW goes to the refund queue (refund_requests + alert, human approval),
 * like every other paid-got-nothing case.
 */
import { describe, expect, it } from 'vitest';
import { decideExpiredPromotionClaim, reconcileEntryPaymentRequest } from './entryPaymentReconcile';
import { reconcileEntryPaymentUpdateOutcome } from './entryPaymentUpdateReconcile';

describe('decideExpiredPromotionClaim', () => {
  it('revives a claim on an offer that expired, as today', () => {
    expect(
      decideExpiredPromotionClaim({ linkedOfferStatus: 'expired', replacementOffer: 'none' })
    ).toBe('revive');
  });

  it('never revives a claim on an offer the club withdrew, whatever else is true', () => {
    for (const replacementOffer of ['none', 'exists', 'unreadable', 'not_checked'] as const) {
      expect(
        decideExpiredPromotionClaim({ linkedOfferStatus: 'withdrawn', replacementOffer })
      ).toBe('offer_withdrawn');
    }
  });

  it('keeps the old rule for a row declined before MYK9-3739 (still promotion-expired)', () => {
    expect(
      decideExpiredPromotionClaim({ linkedOfferStatus: 'declined', replacementOffer: 'none' })
    ).toBe('revive');
    expect(
      decideExpiredPromotionClaim({ linkedOfferStatus: 'declined', replacementOffer: 'exists' })
    ).toBe('replacement_offer');
  });

  it('keeps the existing fail-closed answers', () => {
    expect(
      decideExpiredPromotionClaim({ linkedOfferStatus: 'expired', replacementOffer: 'exists' })
    ).toBe('replacement_offer');
    expect(
      decideExpiredPromotionClaim({ linkedOfferStatus: 'unreadable', replacementOffer: 'none' })
    ).toBe('unverified');
    expect(decideExpiredPromotionClaim({ linkedOfferStatus: null, replacementOffer: 'none' })).toBe(
      'unverified'
    );
    expect(
      decideExpiredPromotionClaim({ linkedOfferStatus: 'expired', replacementOffer: 'unreadable' })
    ).toBe('unverified');
  });

  it('needs the replacement-offer check before it can revive', () => {
    expect(
      decideExpiredPromotionClaim({ linkedOfferStatus: 'expired', replacementOffer: 'not_checked' })
    ).toBe('check_replacement');
  });
});

describe('a late payment on a withdrawn or declined offer goes to the refund queue', () => {
  // Both end the entry 'not_accepted' (MYK9-3736, MYK9-3739) and expire the payment link; a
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
