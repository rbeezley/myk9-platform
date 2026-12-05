// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  isAccountAccessLost,
  syncConnectAccount,
  type ConnectAccountState,
  type ConnectAccountSyncDeps,
} from './connectAccountSync.ts';

const ACCOUNT = 'acct_club_1';

interface Row {
  payouts_enabled: boolean;
  onboarding_complete: boolean;
  livemode: boolean;
}

/**
 * A Stripe account the platform may or may not still reach, and the club's
 * club_stripe_accounts row. Writes go through the same deps the webhook wires.
 */
function world(options: { keyLivemode?: boolean; stripe: ConnectAccountState | 'access-lost' }) {
  const keyLivemode = options.keyLivemode ?? true;
  let stripeAccount = options.stripe;
  const row: Row = { payouts_enabled: true, onboarding_complete: true, livemode: keyLivemode };
  const deps = {
    keyLivemode,
    retrieveAccount: vi.fn(async (id: string) => {
      if (stripeAccount === 'access-lost') {
        throw Object.assign(new Error(`The provided key does not have access to account ${id}`), {
          type: 'StripePermissionError',
          code: 'account_invalid',
          statusCode: 403,
        });
      }
      return stripeAccount;
    }),
    applyCurrentState: vi.fn(async (account: ConnectAccountState, livemode: boolean) => {
      if (livemode !== row.livemode) return;
      row.payouts_enabled = account.payouts_enabled === true;
      row.onboarding_complete = account.details_submitted === true;
    }),
    disableAccount: vi.fn(async (_id: string, livemode: boolean) => {
      if (livemode !== row.livemode) return;
      row.payouts_enabled = false;
      row.onboarding_complete = false;
    }),
  } satisfies ConnectAccountSyncDeps;
  return {
    deps,
    row,
    setStripe(next: ConnectAccountState | 'access-lost') {
      stripeAccount = next;
    },
  };
}

const enabled: ConnectAccountState = {
  id: ACCOUNT,
  details_submitted: true,
  payouts_enabled: true,
};

describe('syncConnectAccount: out-of-order deliveries (MYK9-2436)', () => {
  it('an older account.updated replayed after a deauthorize leaves payouts off', async () => {
    const w = world({ stripe: 'access-lost' });

    await expect(
      syncConnectAccount(w.deps, { trigger: 'deauthorized', accountId: ACCOUNT, livemode: true })
    ).resolves.toBe('disabled-access-lost');
    expect(w.row.payouts_enabled).toBe(false);

    // The account.updated from before the disconnect (its payload said payouts
    // on) arrives late: Stripe is re-read, refuses access, and payouts stay off.
    await expect(
      syncConnectAccount(w.deps, { trigger: 'updated', accountId: ACCOUNT, livemode: true })
    ).resolves.toBe('disabled-access-lost');
    expect(w.row).toEqual({ payouts_enabled: false, onboarding_complete: false, livemode: true });
    expect(w.deps.applyCurrentState).not.toHaveBeenCalled();
  });

  it('an older payouts-off account.updated replayed after payouts returned writes the current "on"', async () => {
    const w = world({ stripe: enabled });
    w.row.payouts_enabled = true;

    await syncConnectAccount(w.deps, { trigger: 'updated', accountId: ACCOUNT, livemode: true });

    expect(w.deps.applyCurrentState).toHaveBeenCalledWith(enabled, true);
    expect(w.row.payouts_enabled).toBe(true);
  });

  it('a deauthorization replayed after the club reconnected writes what Stripe reports now', async () => {
    const w = world({ stripe: enabled });

    await expect(
      syncConnectAccount(w.deps, { trigger: 'deauthorized', accountId: ACCOUNT, livemode: true })
    ).resolves.toBe('applied');

    expect(w.deps.disableAccount).not.toHaveBeenCalled();
    expect(w.row.payouts_enabled).toBe(true);
  });
});

describe('syncConnectAccount: failures retry', () => {
  it('a Stripe read that fails for any other reason throws and writes nothing', async () => {
    const w = world({ stripe: enabled });
    w.deps.retrieveAccount.mockRejectedValueOnce(
      Object.assign(new Error('Too many requests'), { code: 'rate_limit', statusCode: 429 })
    );

    await expect(
      syncConnectAccount(w.deps, { trigger: 'updated', accountId: ACCOUNT, livemode: true })
    ).rejects.toThrow('Too many requests');

    expect(w.deps.applyCurrentState).not.toHaveBeenCalled();
    expect(w.deps.disableAccount).not.toHaveBeenCalled();
  });

  it('a failed database write throws, so the webhook answers 5xx', async () => {
    const w = world({ stripe: enabled });
    w.deps.applyCurrentState.mockRejectedValueOnce(new Error('Could not update: timeout'));
    await expect(
      syncConnectAccount(w.deps, { trigger: 'updated', accountId: ACCOUNT, livemode: true })
    ).rejects.toThrow('Could not update: timeout');

    w.setStripe('access-lost');
    w.deps.disableAccount.mockRejectedValueOnce(new Error('Could not turn payouts off'));
    await expect(
      syncConnectAccount(w.deps, { trigger: 'deauthorized', accountId: ACCOUNT, livemode: true })
    ).rejects.toThrow('Could not turn payouts off');
  });
});

describe('syncConnectAccount: Stripe mode', () => {
  it.each(['updated', 'deauthorized'] as const)(
    'a test-mode %s at a live key writes nothing (production Connect endpoints get test events)',
    async trigger => {
      const w = world({ keyLivemode: true, stripe: 'access-lost' });

      await expect(
        syncConnectAccount(w.deps, { trigger, accountId: ACCOUNT, livemode: false })
      ).resolves.toBe('test-event-ignored');

      expect(w.deps.retrieveAccount).not.toHaveBeenCalled();
      expect(w.deps.applyCurrentState).not.toHaveBeenCalled();
      expect(w.deps.disableAccount).not.toHaveBeenCalled();
    }
  );

  it.each(['updated', 'deauthorized'] as const)(
    'a live-mode %s at a test key throws, so Stripe retries it once the key is corrected',
    async trigger => {
      const w = world({ keyLivemode: false, stripe: enabled });

      await expect(
        syncConnectAccount(w.deps, { trigger, accountId: ACCOUNT, livemode: true })
      ).rejects.toThrow('live-mode event but this function holds a test key');

      expect(w.deps.retrieveAccount).not.toHaveBeenCalled();
      expect(w.deps.applyCurrentState).not.toHaveBeenCalled();
      expect(w.deps.disableAccount).not.toHaveBeenCalled();
    }
  );

  it('writes in the event mode when it matches the key', async () => {
    const w = world({ keyLivemode: false, stripe: 'access-lost' });
    await syncConnectAccount(w.deps, { trigger: 'updated', accountId: ACCOUNT, livemode: false });
    expect(w.deps.disableAccount).toHaveBeenCalledWith(ACCOUNT, false);
  });
});

describe('syncConnectAccount: no account id', () => {
  it('acknowledges a deauthorization without event.account and writes nothing', async () => {
    const w = world({ stripe: enabled });
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});

    await expect(
      syncConnectAccount(w.deps, { trigger: 'deauthorized', accountId: undefined, livemode: true })
    ).resolves.toBe('no-account');

    expect(w.deps.retrieveAccount).not.toHaveBeenCalled();
    expect(w.deps.disableAccount).not.toHaveBeenCalled();
  });
});

describe('isAccountAccessLost', () => {
  it.each([
    [{ code: 'account_invalid', statusCode: 403 }, true],
    [{ code: 'rate_limit', statusCode: 429 }, false],
    [{ code: 'resource_missing', statusCode: 404 }, false],
    [{ statusCode: 500 }, false],
    [new Error('network down'), false],
    [null, false],
    ['account_invalid', false],
  ])('%j -> %s', (error, expected) => {
    expect(isAccountAccessLost(error)).toBe(expected);
  });
});
