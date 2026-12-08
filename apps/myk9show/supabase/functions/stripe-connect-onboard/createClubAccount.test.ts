import { describe, it, expect, vi } from 'vitest';
import { createClubAccount, type CreateClubAccountDeps } from './createClubAccount';
import type { ClubAccountFacts } from './clubAccountParams';

const facts: ClubAccountFacts = {
  clubId: 'club-1',
  clubName: 'Heartland Scent Work Club',
  clubWebsite: 'heartlandscent.org',
  contactEmail: 'treasurer@example.com',
  hasEin: true,
};

function stripeError(fields: Record<string, unknown>) {
  return Object.assign(new Error('Not a valid URL'), { type: 'StripeInvalidRequestError' }, fields);
}

describe('createClubAccount (MYK9-1955)', () => {
  it('creates the account with the pre-filled params and returns its id', async () => {
    const createAccount = vi
      .fn<CreateClubAccountDeps['createAccount']>()
      .mockResolvedValue('acct_1');

    await expect(createClubAccount({ createAccount }, facts)).resolves.toBe('acct_1');
    expect(createAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        business_type: 'non_profit',
        business_profile: expect.objectContaining({ url: 'https://heartlandscent.org/' }),
      })
    );
  });

  it.each([{ code: 'url_invalid' }, { param: 'business_profile[url]' }])(
    'retries once without the website when Stripe refuses it (%j)',
    async fields => {
      const createAccount = vi
        .fn<CreateClubAccountDeps['createAccount']>()
        .mockRejectedValueOnce(stripeError(fields))
        .mockResolvedValueOnce('acct_2');

      await expect(createClubAccount({ createAccount }, facts)).resolves.toBe('acct_2');
      expect(createAccount).toHaveBeenCalledTimes(2);
      expect(createAccount.mock.calls[1][0].business_profile).not.toHaveProperty('url');
    }
  );

  it('does not retry any other refusal', async () => {
    const refusal = stripeError({ code: 'parameter_invalid_empty', param: 'email' });
    const createAccount = vi
      .fn<CreateClubAccountDeps['createAccount']>()
      .mockRejectedValue(refusal);

    await expect(createClubAccount({ createAccount }, facts)).rejects.toBe(refusal);
    expect(createAccount).toHaveBeenCalledTimes(1);
  });

  it('does not retry a url refusal when no website was sent', async () => {
    const refusal = stripeError({ code: 'url_invalid' });
    const createAccount = vi
      .fn<CreateClubAccountDeps['createAccount']>()
      .mockRejectedValue(refusal);

    await expect(
      createClubAccount({ createAccount }, { ...facts, clubWebsite: null })
    ).rejects.toBe(refusal);
    expect(createAccount).toHaveBeenCalledTimes(1);
  });
});
