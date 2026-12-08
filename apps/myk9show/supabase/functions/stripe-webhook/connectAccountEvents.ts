// account.updated / account.application.deauthorized handlers
// (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { accountToRowPatch } from '../_shared/connectAccountMapper.ts';
import { alertAdmin, resolveOperatorAlerts } from '../_shared/alertAdmin.ts';
import { createPayoutsDisabledDeps, notifyPayoutsTurnedOff } from './payoutsDisabledNotice.ts';
import { createPayoutsReturnedDeps, resolvePayoutsReturned } from './payoutsReturnedNotice.ts';
import { createResendSender } from '../_shared/clubMoneyEmails.ts';
import { throwIfDbError } from './transientDbError.ts';
import { syncConnectAccount, type ConnectAccountState } from './connectAccountSync.ts';
import { resendApiKey, FROM_EMAIL, stripe, stripeLivemode, supabase } from './webhookContext.ts';

/** account.updated: write the account as Stripe reports it now (connectAccountSync.ts). */
export async function handleAccountUpdated(accountId: string, event: Stripe.Event) {
  await syncConnectAccount(connectAccountSyncDeps(event.id), {
    trigger: 'updated',
    accountId,
    livemode: event.livemode,
  });
}

/** A club disconnected the platform: re-read the account, payouts off once access is lost. */
export async function handleAccountDeauthorized(
  accountId: string | undefined,
  event: Stripe.Event
) {
  await syncConnectAccount(connectAccountSyncDeps(event.id), {
    trigger: 'deauthorized',
    accountId,
    livemode: event.livemode,
  });
}

/**
 * The database and Stripe side of syncConnectAccount (connectAccountSync.ts) for
 * one event. Every failed read or write throws, so Stripe redelivers the event.
 */
function connectAccountSyncDeps(eventId: string) {
  return {
    keyLivemode: stripeLivemode,
    retrieveAccount: async (accountId: string): Promise<ConnectAccountState> =>
      await stripe.accounts.retrieve(accountId),
    applyCurrentState: (account: ConnectAccountState, livemode: boolean) =>
      applyCurrentAccountState(account, livemode, eventId),
    disableAccount: async (accountId: string, livemode: boolean) => {
      const { error } = await supabase
        .from('club_stripe_accounts')
        .update({ onboarding_complete: false, payouts_enabled: false })
        .eq('stripe_account_id', accountId)
        .eq('livemode', livemode);
      throwIfDbError(error, `Could not turn payouts off for ${accountId}`);
    },
  };
}

/**
 * Mirror a connected account's onboarding/payout flags, as Stripe reports them
 * now, onto club_stripe_accounts.
 */
async function applyCurrentAccountState(
  account: ConnectAccountState,
  livemode: boolean,
  eventId: string
) {
  const patch = accountToRowPatch(account, livemode);
  // The state was read now, so alert ordering uses the read time, not the
  // (possibly older) event's: a current "on" closes any earlier off alert.
  const observedAt = new Date();
  // MYK9-1986/2191: claims the true -> false transition before the patch below: one club email, one operator alert.
  await notifyPayoutsTurnedOff(
    createPayoutsDisabledDeps(
      supabase,
      account.id,
      createResendSender(resendApiKey, FROM_EMAIL),
      Deno.env.get('SITE_URL'),
      { alert: alertAdmin, eventId, eventCreatedAt: observedAt, livemode }
    ),
    patch
  );
  // MYK9-2540: payouts on resolves the open payouts-off alerts of this account's clubs.
  await resolvePayoutsReturned(
    createPayoutsReturnedDeps(supabase, account.id, livemode, observedAt, resolveOperatorAlerts),
    patch
  );
  const { data, error } = await supabase
    .from('club_stripe_accounts')
    .update(patch)
    .eq('stripe_account_id', account.id)
    .eq('livemode', livemode)
    .select('id');
  throwIfDbError(error, `Could not update club_stripe_accounts for ${account.id}`);
  if (!data || data.length === 0) {
    console.log(`account.updated for ${account.id} matched no club — ignoring`);
    return;
  }
  console.log(
    `Connect account ${account.id}: onboarding_complete=${patch.onboarding_complete}, payouts_enabled=${patch.payouts_enabled}`
  );
}
