/**
 * MYK9-3447. One rule: a browser push subscription exists only while an account
 * is signed in on this device. Anonymous (passcode) sessions cannot claim one.
 *
 * Nothing is remembered between runs. The stored auth session says whether the
 * rule holds, so whatever failed to unsubscribe is redone on the next start,
 * reconnect or sign-out event. Only explicit sign-outs can delete the server
 * row (it needs the session); any other row left behind points at a dead
 * endpoint, which the push senders delete on their next 404/410.
 */
import {
  isPushSupported,
  lookupExistingSubscription,
  unsubscribeFromPush,
} from '@myk9/notifications';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { supabase } from '@/services/database/supabaseClient';
import { useNotificationStore } from '@/store/notificationStore';
import { closeNoticesExceptHeld } from '@/utils/venueDisplayNotices';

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

/**
 * Whether auth-js still holds an account. An expired token still counts: offline
 * it cannot refresh, and SIGNED_OUT is what removes it. Unreadable storage
 * counts too, so a doubt never switches off a signed-in user's alerts.
 */
function hasStoredAccount(): boolean {
  try {
    const key = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
    const raw = window.localStorage.getItem(key);
    if (!raw) return false;
    const stored = JSON.parse(raw) as { user?: { is_anonymous?: boolean } | null };
    return !!stored.user && stored.user.is_anonymous !== true;
  } catch {
    return true;
  }
}

/** Popups already on screen would otherwise be read by the next person. */
async function closeShownNotices(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  await bounded(
    closeNoticesExceptHeld(async () => {
      const registration = await navigator.serviceWorker.ready;
      return registration.getNotifications();
    })
  );
}

async function dropBrowserSubscription(): Promise<void> {
  await bounded(unsubscribeFromPush());
  try {
    useNotificationStore.getState().updatePreferences({ pushEnabled: false });
  } catch (error) {
    // Full storage must not stop a sign-out.
    console.error('Could not save the push preference:', error);
  }
}

/** Explicit sign-out: call while the session is still live. Never throws. */
export async function releaseDevicePushSubscription(): Promise<void> {
  if (!isPushSupported()) return;
  const lookup = await bounded(lookupExistingSubscription());
  if (lookup?.status === 'subscribed') {
    // RLS limits the delete to the caller's own row.
    await bounded(
      supabase.from('push_subscriptions').delete().eq('endpoint', lookup.subscription.endpoint)
    );
  }
  await dropBrowserSubscription();
  await closeShownNotices();
}

/**
 * Restores the rule when no account is signed in; does nothing otherwise.
 * `signedOutNow` also closes popups when there was no subscription. Never throws.
 */
export async function dropSignedOutDevicePush({ signedOutNow = false } = {}): Promise<void> {
  if (!isPushSupported() || hasStoredAccount()) return;
  const lookup = await bounded(lookupExistingSubscription());
  // Asked again: someone may have signed in while the browser was answering.
  if (hasStoredAccount()) return;
  const subscribed = lookup?.status === 'subscribed';
  if (subscribed) await dropBrowserSubscription();
  if (subscribed || signedOutNow) await closeShownNotices();
}
