/**
 * MYK9-3447. One rule: a browser push subscription exists only while the account
 * that claimed it is signed in on this device. Anonymous (passcode) sessions
 * cannot claim one.
 *
 * No cleanup is queued. The stored auth session and the recorded claimant say
 * whether the rule holds, so a failed unsubscribe is redone on the next start,
 * reconnect or auth event, including under a different account. Only an
 * explicit sign-out can delete the server row (it needs the session); any other
 * row left behind points at a dead endpoint, which the push senders delete on
 * their next 404/410. Until the unsubscribe succeeds, the signed-out marker keeps
 * the service worker from showing private text.
 */
import {
  isPushSupported,
  lookupExistingSubscription,
  unsubscribeFromPush,
} from '@myk9/notifications';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { supabase } from '@/services/database/supabaseClient';
import { useNotificationStore } from '@/store/notificationStore';
import { setPushSignedOut } from '@/utils/pushSignedOutMarker';
import { closeNoticesExceptHeld } from '@/utils/venueDisplayNotices';

const OWNER_KEY = 'myk9-push-owner';

interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** The claim RPC is newer than the generated `Database` types; narrow it here. */
interface PushSubscriptionRpc {
  rpc: (
    functionName: string,
    args: Record<string, unknown>
  ) => PromiseLike<{ error: { message: string } | null }>;
}

/** Sign-out must not hang on a dead network or a stuck push service. */
export const PUSH_RELEASE_STEP_TIMEOUT_MS = 3_000;

/** Resolves `undefined` when the step fails or outlasts the timeout. */
async function bounded<T>(step: PromiseLike<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(step),
      new Promise<undefined>(resolve => {
        timer = setTimeout(() => resolve(undefined), PUSH_RELEASE_STEP_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Moves on every sign-out or lost claim, so a late claim answer can tell. */
let generation = 0;

async function hidePrivateText(): Promise<void> {
  generation += 1;
  await setPushSignedOut(true);
}

/** Saves the endpoint for the signed-in account and records who claimed it. */
export async function claimDevicePush(userId: string, data: Subscription) {
  const startedAt = generation;
  const result = await (supabase as unknown as PushSubscriptionRpc).rpc(
    'claim_my_push_subscription',
    { p_endpoint: data.endpoint, p_p256dh: data.keys.p256dh, p_auth: data.keys.auth }
  );
  // A sign-out or account change while the server was answering wins.
  if (!result.error && generation === startedAt && storedAccountId() === userId) {
    try {
      localStorage.setItem(OWNER_KEY, userId);
    } catch {
      // Without the record, only the signed-out half of the rule applies.
    }
    await setPushSignedOut(false);
  }
  return result;
}

/**
 * The account auth-js still holds: its id, `null` when signed out, `undefined`
 * when storage cannot be read. An expired token still counts: offline it cannot
 * refresh, and SIGNED_OUT is what removes it.
 */
function storedAccountId(): string | null | undefined {
  try {
    const key = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const stored = JSON.parse(raw) as { user?: { id?: string; is_anonymous?: boolean } | null };
    return stored.user && stored.user.is_anonymous !== true ? (stored.user.id ?? null) : null;
  } catch {
    return undefined;
  }
}

/** A doubt never switches off a signed-in user's alerts. */
function ruleHolds(): boolean {
  const account = storedAccountId();
  if (account === undefined) return true;
  if (account === null) return false;
  const owner = localStorage.getItem(OWNER_KEY);
  return owner === null || owner === account;
}

/** Without a worker there is nothing to unsubscribe or close, and `ready` never settles. */
async function hasWorker(): Promise<boolean> {
  if (!isPushSupported()) return false;
  return !!(await bounded(Promise.resolve().then(() => navigator.serviceWorker.getRegistration())));
}

/** Popups already on screen would otherwise be read by the next person. */
async function closeShownNotices(): Promise<void> {
  await bounded(
    closeNoticesExceptHeld(async () => {
      const registration = await navigator.serviceWorker.ready;
      return registration.getNotifications();
    })
  );
}

/**
 * Explicit sign-out, while the session is still live: stops the server sending to
 * this device. The browser is left subscribed until the sign-out has happened.
 * Never throws. Resolves to an undo for a sign-out that failed.
 */
export async function deleteDevicePushRow(): Promise<() => Promise<void>> {
  const account = storedAccountId();
  // First, so closing the app part-way still leaves private text hidden.
  await hidePrivateText();
  const unmark = () => setPushSignedOut(false);
  if (!account || !(await hasWorker())) return unmark;
  const lookup = await bounded(lookupExistingSubscription());
  if (lookup?.status !== 'subscribed') return unmark;
  const { subscription } = lookup;
  // By user too: a platform admin's policy reaches other accounts' rows.
  const deleted = await bounded(
    supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', subscription.endpoint)
      .eq('user_id', account)
      .select('id')
  );
  return async () => {
    await unmark();
    // Only a delete the server answered with "nothing" needs no restore.
    const untouched = deleted && !deleted.error && !deleted.data?.length;
    if (!untouched && storedAccountId() === account) {
      await bounded(claimDevicePush(account, subscription));
    }
  };
}

/**
 * Restores the rule; does nothing while it holds. `signedOutNow` also closes
 * popups when there was no subscription. Never throws.
 */
export async function dropStaleDevicePush({ signedOutNow = false } = {}): Promise<void> {
  const account = storedAccountId();
  if (!ruleHolds()) await hidePrivateText();
  // The claimant is back: its alerts may show their text again.
  else if (account && localStorage.getItem(OWNER_KEY) === account) await setPushSignedOut(false);
  if (ruleHolds() || !(await hasWorker())) return;
  const lookup = await bounded(lookupExistingSubscription());
  // Asked again: someone may have signed in while the browser was answering.
  if (ruleHolds()) return;
  const subscribed = lookup?.status === 'subscribed';
  if (subscribed) {
    await bounded(unsubscribeFromPush());
    try {
      useNotificationStore.getState().updatePreferences({ pushEnabled: false });
    } catch (error) {
      // Full storage must not stop a sign-out.
      console.error('Could not save the push preference:', error);
    }
  }
  if (subscribed || signedOutNow) await closeShownNotices();
}
