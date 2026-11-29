// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { lookupProcessingFee, type ProcessingFeeStripe } from './processingFee';

function stripeStub(opts: { intent?: () => Promise<unknown>; session?: () => Promise<unknown> }) {
  const intentRetrieve = vi.fn(opts.intent ?? (async () => ({})));
  const sessionRetrieve = vi.fn(opts.session ?? (async () => ({})));
  const stripe = {
    paymentIntents: { retrieve: intentRetrieve },
    checkout: { sessions: { retrieve: sessionRetrieve } },
  } as unknown as ProcessingFeeStripe;
  return { stripe, intentRetrieve, sessionRetrieve };
}

function stripeError(type: string, code?: string) {
  return Object.assign(new Error(`${type} ${code ?? ''}`), { type, code });
}

describe('lookupProcessingFee', () => {
  it('returns the balance-transaction fee, asking for the expanded charge', async () => {
    const { stripe, intentRetrieve } = stripeStub({
      intent: async () => ({ latest_charge: { balance_transaction: { fee: 187 } } }),
    });

    expect(await lookupProcessingFee(stripe, { paymentIntentId: 'pi_1' })).toEqual({
      kind: 'fee',
      feeCents: 187,
    });
    expect(intentRetrieve).toHaveBeenCalledWith('pi_1', {
      expand: ['latest_charge.balance_transaction'],
    });
  });

  it('reads pending while the charge or its balance transaction does not exist yet', async () => {
    for (const intent of [
      { latest_charge: null },
      { latest_charge: 'ch_unexpanded' },
      { latest_charge: { balance_transaction: null } },
      { latest_charge: { balance_transaction: 'txn_unexpanded' } },
    ]) {
      const { stripe } = stripeStub({ intent: async () => intent });
      expect(await lookupProcessingFee(stripe, { paymentIntentId: 'pi_1' })).toEqual({
        kind: 'pending',
      });
    }
  });

  it('reads a missing intent as not_found', async () => {
    const { stripe } = stripeStub({
      intent: async () => {
        throw stripeError('StripeInvalidRequestError', 'resource_missing');
      },
    });
    expect((await lookupProcessingFee(stripe, { paymentIntentId: 'pi_gone' })).kind).toBe(
      'not_found'
    );
  });

  it('reads a rejected key as config_error', async () => {
    for (const type of ['StripeAuthenticationError', 'StripePermissionError']) {
      const { stripe } = stripeStub({
        intent: async () => {
          throw stripeError(type);
        },
      });
      expect((await lookupProcessingFee(stripe, { paymentIntentId: 'pi_1' })).kind).toBe(
        'config_error'
      );
    }
  });

  it('reads rate limits, connection and Stripe errors as transient', async () => {
    for (const type of ['StripeRateLimitError', 'StripeConnectionError', 'StripeAPIError']) {
      const { stripe } = stripeStub({
        intent: async () => {
          throw stripeError(type);
        },
      });
      expect((await lookupProcessingFee(stripe, { paymentIntentId: 'pi_1' })).kind).toBe(
        'transient'
      );
    }
  });

  it('with no intent id, reads the fee through the checkout session', async () => {
    const { stripe, sessionRetrieve, intentRetrieve } = stripeStub({
      session: async () => ({
        payment_intent: { latest_charge: { balance_transaction: { fee: 92 } } },
      }),
    });

    expect(
      await lookupProcessingFee(stripe, { paymentIntentId: null, checkoutSessionId: 'cs_1' })
    ).toEqual({ kind: 'fee', feeCents: 92 });
    expect(sessionRetrieve).toHaveBeenCalledWith('cs_1', {
      expand: ['payment_intent.latest_charge.balance_transaction'],
    });
    expect(intentRetrieve).not.toHaveBeenCalled();
  });

  it('reads an unexpanded session intent by its id', async () => {
    const { stripe, intentRetrieve } = stripeStub({
      session: async () => ({ payment_intent: 'pi_from_session' }),
      intent: async () => ({ latest_charge: { balance_transaction: { fee: 40 } } }),
    });

    expect(
      await lookupProcessingFee(stripe, { paymentIntentId: null, checkoutSessionId: 'cs_1' })
    ).toEqual({ kind: 'fee', feeCents: 40 });
    expect(intentRetrieve).toHaveBeenCalledWith('pi_from_session', {
      expand: ['latest_charge.balance_transaction'],
    });
  });

  it('reads a session with no intent, or no ids at all, as not_found', async () => {
    const { stripe, intentRetrieve, sessionRetrieve } = stripeStub({
      session: async () => ({ payment_intent: null }),
    });
    expect(
      (await lookupProcessingFee(stripe, { paymentIntentId: null, checkoutSessionId: 'cs_1' })).kind
    ).toBe('not_found');

    sessionRetrieve.mockClear();
    expect((await lookupProcessingFee(stripe, { paymentIntentId: null })).kind).toBe('not_found');
    expect(sessionRetrieve).not.toHaveBeenCalled();
    expect(intentRetrieve).not.toHaveBeenCalled();
  });
});
