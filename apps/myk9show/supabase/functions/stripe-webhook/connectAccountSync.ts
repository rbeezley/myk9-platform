// Connect account sync for account.updated and account.application.deauthorized
// (MYK9-2436, owner rule "Always re-read Stripe, then retry").
//
// Stripe can deliver an old account event after a newer one, so the event's
// payload is never written. The handler reads the account from Stripe NOW and
// writes that. When Stripe confirms the platform has lost access to the
// account (`account_invalid`, HTTP 403), payouts go off: that state cannot be
// wrong for a club that has disconnected. Any other read or write failure
// throws, so the webhook answers 5xx and Stripe redelivers the event.
//
// This function holds one Stripe key, which reads only its own mode. An event
// from the other mode cannot be re-read: it is acknowledged without a write,
// except a deauthorization, which turns payouts off for the EVENT's mode (off
// is always safe). This deployment's payout run never uses the other mode's
// rows (cron-process-payouts skips them with a mode-mismatch alert).
//
// Kept free of Deno and npm imports so vitest can run it.

/** The account fields the row mirrors (connectAccountMapper.ts). */
export interface ConnectAccountState {
  id: string;
  details_submitted?: boolean;
  payouts_enabled?: boolean;
}

export type ConnectAccountTrigger = 'updated' | 'deauthorized';

export interface ConnectAccountSyncDeps {
  /** The mode of this function's Stripe key. */
  keyLivemode: boolean;
  /** stripe.accounts.retrieve with that key; throws Stripe's error. */
  retrieveAccount: (accountId: string) => Promise<ConnectAccountState>;
  /** Write the account as Stripe reports it now, in that mode. Throws when the write fails. */
  applyCurrentState: (account: ConnectAccountState, livemode: boolean) => Promise<void>;
  /** Payouts off and onboarding incomplete for the account's rows in that mode. Throws when the write fails. */
  disableAccount: (accountId: string, livemode: boolean) => Promise<void>;
}

export interface ConnectAccountEvent {
  trigger: ConnectAccountTrigger;
  accountId: string | undefined;
  livemode: boolean;
}

export type ConnectAccountSyncOutcome =
  'no-account' | 'other-mode-ignored' | 'disabled-other-mode' | 'disabled-access-lost' | 'applied';

/**
 * Stripe's answer when the key cannot reach a connected account: it no longer
 * grants the platform access, is not connected, or does not exist. Only this
 * code counts as "access confirmed lost"; a timeout, rate limit or 5xx is a
 * failure to read and is retried.
 */
export function isAccountAccessLost(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === 'account_invalid';
}

export async function syncConnectAccount(
  deps: ConnectAccountSyncDeps,
  event: ConnectAccountEvent
): Promise<ConnectAccountSyncOutcome> {
  const { accountId, livemode, trigger } = event;
  if (!accountId) {
    console.error(`account ${trigger} event without an account id: cannot map it to a club`);
    return 'no-account';
  }

  if (livemode !== deps.keyLivemode) {
    if (trigger === 'deauthorized') {
      await deps.disableAccount(accountId, livemode);
      console.log(
        `Connect account ${accountId} deauthorized in the other Stripe mode: payouts off for that mode`
      );
      return 'disabled-other-mode';
    }
    console.log(
      `account.updated for ${accountId} is in the other Stripe mode; this key cannot re-read it, so nothing is written`
    );
    return 'other-mode-ignored';
  }

  let account: ConnectAccountState;
  try {
    account = await deps.retrieveAccount(accountId);
  } catch (error) {
    if (!isAccountAccessLost(error)) throw error;
    await deps.disableAccount(accountId, livemode);
    console.log(`Connect account ${accountId}: Stripe access lost, payouts off`);
    return 'disabled-access-lost';
  }

  await deps.applyCurrentState(account, livemode);
  return 'applied';
}
