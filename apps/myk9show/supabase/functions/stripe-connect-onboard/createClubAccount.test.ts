import { describe, it, expect, vi } from 'vitest';
import { createClubAccount, StripeV2Error, STRIPE_V2_API_VERSION } from './createClubAccount';
import { classifyOnboardError } from './classifyOnboardError';
import type { ClubAccountFacts } from './clubAccountParams';

const facts: ClubAccountFacts = {
  clubId: 'club-1',
  clubName: 'Heartland Scent Work Club',
  clubWebsite: 'heartlandscent.org',
  contactEmail: 'treasurer@example.com',
  hasEin: true,
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

function sentBody(fetchMock: ReturnType<typeof vi.fn>, call: number) {
  return JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string);
}

describe('createClubAccount (MYK9-1955)', () => {
  it('posts to the v2 accounts endpoint with a GA version and returns the id', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { id: 'acct_123' }));

    const id = await createClubAccount(
      { secretKey: 'sk_test_x', fetch: fetchMock },
      facts,
      'idem-1'
    );

    expect(id).toBe('acct_123');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.stripe.com/v2/core/accounts',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer sk_test_x',
          'Stripe-Version': STRIPE_V2_API_VERSION,
          'Idempotency-Key': 'idem-1',
        }),
      })
    );
    expect(STRIPE_V2_API_VERSION).not.toMatch(/preview/);
    expect(sentBody(fetchMock, 0).identity.entity_type).toBe('non_profit');
  });

  it('retries once without the website when Stripe refuses it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(400, { error: { code: 'url_invalid' } }))
      .mockResolvedValueOnce(jsonResponse(200, { id: 'acct_456' }));

    const id = await createClubAccount(
      { secretKey: 'sk_test_x', fetch: fetchMock },
      facts,
      'idem-2'
    );

    expect(id).toBe('acct_456');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentBody(fetchMock, 0).defaults.profile.business_url).toBe(
      'https://heartlandscent.org/'
    );
    expect(sentBody(fetchMock, 1).defaults.profile).not.toHaveProperty('business_url');
  });

  it('does not retry any other refusal', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(400, { error: { code: 'capability_not_available_in_country' } })
      );

    const failure = createClubAccount(
      { secretKey: 'sk_test_x', fetch: fetchMock },
      facts,
      'idem-3'
    );

    await expect(failure).rejects.toMatchObject({
      statusCode: 400,
      code: 'capability_not_available_in_country',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a capability refusal is "onboarding failed", not "Stripe is still verifying"', () => {
    const error = new StripeV2Error(400, 'capability_not_available_in_country');
    expect(error.message).not.toMatch(/capabilit/);
    expect(classifyOnboardError(error)).toBe('onboarding_failed');
  });

  it.each([
    [500, 'stripe_unavailable'],
    [429, 'stripe_unavailable'],
    [400, 'onboarding_failed'],
  ] as const)('HTTP %i classifies as %s', (status, expected) => {
    expect(classifyOnboardError(new StripeV2Error(status, undefined))).toBe(expected);
  });

  it('a network failure classifies as unreachable', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const failure = createClubAccount({ secretKey: 'sk_test_x', fetch: fetchMock }, facts, 'i');
    await expect(failure).rejects.toThrow();
    const error = await failure.catch(e => e);
    expect(classifyOnboardError(error)).toBe('stripe_unavailable');
  });

  it('a 200 without an account id is a failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, {}));
    await expect(
      createClubAccount({ secretKey: 'sk_test_x', fetch: fetchMock }, facts, 'i')
    ).rejects.toMatchObject({ code: 'missing_account_id' });
  });
});
