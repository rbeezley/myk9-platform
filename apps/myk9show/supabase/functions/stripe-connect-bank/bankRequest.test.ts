import { describe, expect, it } from 'vitest';
import { parseBankRequest } from './bankRequest';
import { decideBankAuthorization, NOT_THIS_CLUBS_ADMIN_BANK_ERROR } from './bankAuthorization';
import { classifyBankError } from './classifyBankError';

describe('parseBankRequest (MYK9-1984)', () => {
  it('accepts the two actions', () => {
    expect(parseBankRequest('{"club_id":"c1","action":"details"}')).toEqual({
      ok: true,
      value: { club_id: 'c1', action: 'details' },
    });
    expect(parseBankRequest('{"club_id":"c1","action":"change"}')).toEqual({
      ok: true,
      value: { club_id: 'c1', action: 'change' },
    });
  });

  it('refuses a bad body with a 400 message, never a throw', () => {
    expect(parseBankRequest('not json')).toEqual({ ok: false, error: 'Invalid JSON body' });
    expect(parseBankRequest('[]')).toEqual({ ok: false, error: 'Invalid JSON body' });
    for (const body of ['{}', '{"club_id":"c1"}', '{"club_id":"c1","action":"onboard"}']) {
      expect(parseBankRequest(body)).toEqual({
        ok: false,
        error: 'Missing required parameters: club_id, action',
      });
    }
  });
});

describe('decideBankAuthorization (MYK9-1984)', () => {
  it('lets only this club’s admin through', () => {
    expect(decideBankAuthorization(true, null)).toEqual({ ok: true });
    expect(decideBankAuthorization(false, null)).toEqual({
      ok: false,
      status: 403,
      error: NOT_THIS_CLUBS_ADMIN_BANK_ERROR,
    });
    expect(decideBankAuthorization(null, null)).toMatchObject({ ok: false, status: 403 });
  });

  it('keeps an RPC failure a 500, not a permission answer', () => {
    expect(decideBankAuthorization(true, { message: 'boom' })).toEqual({
      ok: false,
      status: 500,
      error: 'Authorization check failed',
    });
  });
});

describe('classifyBankError (MYK9-1984)', () => {
  it('names an unreachable provider', () => {
    expect(classifyBankError({ type: 'StripeConnectionError' })).toBe('stripe_unavailable');
    expect(classifyBankError({ type: 'StripeAPIError', statusCode: 503 })).toBe(
      'stripe_unavailable'
    );
  });

  it('names an account Stripe will not open', () => {
    expect(classifyBankError({ type: 'StripeInvalidRequestError', code: 'resource_missing' })).toBe(
      'stripe_account_unavailable'
    );
    expect(classifyBankError({ type: 'StripePermissionError' })).toBe('stripe_account_unavailable');
  });

  it('falls back to a generic code, never raw text', () => {
    expect(classifyBankError(new Error('acct_123 exploded'))).toBe('bank_failed');
    expect(classifyBankError(undefined)).toBe('bank_failed');
  });
});
