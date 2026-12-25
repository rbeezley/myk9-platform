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
      paymentLinkNoticeFor('success', {
        success: true,
        verificationStatus: 'succeeded',
        checkoutOutcome: 'paid_entries',
        totalAmountCents: 3745,
        confirmationNumber: 'AB12',
      })
    ).toEqual({ kind: 'paid', amountCents: 3745, confirmationNumber: 'AB12' });
  });

  it('says paid, not "nothing charged", when a cancel address is reached after paying', () => {
    expect(
      paymentLinkNoticeFor('cancelled', { success: true, verificationStatus: 'succeeded' })
    ).toEqual({ kind: 'paid', amountCents: null, confirmationNumber: null });
  });

  it('maps a refunded checkout to refunded', () => {
    expect(
      paymentLinkNoticeFor('success', {
        success: true,
        verificationStatus: 'succeeded',
        checkoutOutcome: 'full_overflow_refund',
      })
    ).toEqual({ kind: 'refunded' });
    expect(
      paymentLinkNoticeFor('success', { success: false, verificationStatus: 'refunded', error: '' })
    ).toEqual({ kind: 'refunded' });
  });

  it('maps processing and failed orders', () => {
    expect(
      paymentLinkNoticeFor('success', {
        success: false,
        verificationStatus: 'processing',
        error: '',
      })
    ).toEqual({ kind: 'processing' });
    expect(
      paymentLinkNoticeFor('success', { success: false, verificationStatus: 'failed', error: '' })
    ).toEqual({ kind: 'notCharged' });
  });

  it('falls back to the redirect when this viewer cannot read the order', () => {
    expect(
      paymentLinkNoticeFor('success', {
        success: false,
        verificationStatus: 'not_found',
        error: '',
      })
    ).toEqual({ kind: 'sent' });
    expect(
      paymentLinkNoticeFor('cancelled', {
        success: false,
        verificationStatus: 'not_found',
        error: '',
      })
    ).toEqual({ kind: 'notCharged' });
    expect(
      paymentLinkNoticeFor('success', {
        success: false,
        verificationStatus: 'unavailable',
        error: '',
      })
    ).toEqual({ kind: 'sent' });
  });
});
