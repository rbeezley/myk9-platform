import { describe, expect, it } from 'vitest';
import {
  paymentLinkNoticeFor,
  paymentLinkReturnUrls,
  readPaymentLinkReturn,
} from './paymentLinkReturn';

describe('paymentLinkReturnUrls', () => {
  it('returns to the public show page with Stripe’s literal session token', () => {
    expect(paymentLinkReturnUrls('https://myk9show.com', 'show-1')).toEqual({
      successUrl:
        'https://myk9show.com/shows/show-1?payment=success&session_id={CHECKOUT_SESSION_ID}',
      cancelUrl:
        'https://myk9show.com/shows/show-1?payment=cancelled&session_id={CHECKOUT_SESSION_ID}',
    });
  });
});

describe('readPaymentLinkReturn', () => {
  it('reads a filled-in return', () => {
    expect(
      readPaymentLinkReturn(new URLSearchParams('payment=success&session_id=cs_test_1'))
    ).toEqual({ outcome: 'success', sessionId: 'cs_test_1' });
  });

  it('keeps links made before the session id rode along', () => {
    expect(readPaymentLinkReturn(new URLSearchParams('payment=cancelled'))).toEqual({
      outcome: 'cancelled',
      sessionId: null,
    });
  });

  it('treats an unfilled token as no session', () => {
    expect(
      readPaymentLinkReturn(new URLSearchParams('payment=success&session_id={CHECKOUT_SESSION_ID}'))
    ).toEqual({ outcome: 'success', sessionId: null });
  });

  it('ignores other payment markers', () => {
    expect(readPaymentLinkReturn(new URLSearchParams('payment=pending'))).toBeNull();
    expect(readPaymentLinkReturn(new URLSearchParams(''))).toBeNull();
  });
});

describe('paymentLinkNoticeFor', () => {
  it('names the amount and confirmation number of a paid order', () => {
    expect(
      paymentLinkNoticeFor(
        'success',
        {
          success: true,
          verificationStatus: 'succeeded',
          checkoutOutcome: 'paid_entries',
          showId: 'show-1',
          totalAmountCents: 3745,
          confirmationNumber: 'AB12',
        },
        'show-1'
      )
    ).toEqual({ kind: 'paid', amountCents: 3745, confirmationNumber: 'AB12' });
  });

  it('says paid, not "nothing charged", when a cancel address is reached after paying', () => {
    expect(
      paymentLinkNoticeFor(
        'cancelled',
        { success: true, verificationStatus: 'succeeded' },
        'show-1'
      )
    ).toEqual({ kind: 'paid', amountCents: null, confirmationNumber: null });
  });

  it('gives no verdict for an order that belongs to another show', () => {
    expect(
      paymentLinkNoticeFor(
        'success',
        { success: true, verificationStatus: 'succeeded', showId: 'show-2' },
        'show-1'
      )
    ).toEqual({ kind: 'returnedUnverified' });
  });

  it('gives no verdict for a failed, processing or refunded order of another show', () => {
    for (const status of ['failed', 'processing', 'refunded'] as const) {
      expect(
        paymentLinkNoticeFor(
          'cancelled',
          { success: false, verificationStatus: status, error: '', showId: 'show-2' },
          'show-1'
        )
      ).toEqual({ kind: 'leftUnverified' });
    }
  });

  it('keeps a refund in progress apart from an issued one', () => {
    const refund = (refundStatus: 'issued' | 'processing') =>
      paymentLinkNoticeFor(
        'success',
        {
          success: true,
          verificationStatus: 'succeeded',
          checkoutOutcome: 'full_overflow_refund',
          refundStatus,
        },
        'show-1'
      );
    expect(refund('processing')).toEqual({ kind: 'refunding' });
    expect(refund('issued')).toEqual({ kind: 'refunded' });
    expect(
      paymentLinkNoticeFor(
        'success',
        { success: false, verificationStatus: 'refunded', error: '' },
        'show-1'
      )
    ).toEqual({ kind: 'refunded' });
  });

  it('maps processing and failed orders', () => {
    expect(
      paymentLinkNoticeFor(
        'success',
        { success: false, verificationStatus: 'processing', error: '' },
        'show-1'
      )
    ).toEqual({ kind: 'processing' });
    expect(
      paymentLinkNoticeFor(
        'success',
        { success: false, verificationStatus: 'failed', error: '' },
        'show-1'
      )
    ).toEqual({ kind: 'notCharged' });
  });

  it('gives no verdict when this viewer cannot read the order', () => {
    const unread = (outcome: 'success' | 'cancelled', status: 'not_found' | 'unavailable') =>
      paymentLinkNoticeFor(
        outcome,
        { success: false, verificationStatus: status, error: '' },
        'show-1'
      );
    expect(unread('success', 'not_found')).toEqual({ kind: 'returnedUnverified' });
    expect(unread('success', 'unavailable')).toEqual({ kind: 'returnedUnverified' });
    expect(unread('cancelled', 'not_found')).toEqual({ kind: 'leftUnverified' });
  });
});
