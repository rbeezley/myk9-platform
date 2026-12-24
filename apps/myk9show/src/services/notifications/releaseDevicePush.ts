/**
 * MYK9-3447: signing out turns off this device's push notifications.
 *
 * The server row can only be deleted while the session is live, so that happens
 * before the sign-out. The browser is unsubscribed once the session is gone, and
 * again on the next start or sign-in if that did not work (MYK9-3545). A row
 * left behind points at a dead endpoint, which the push senders delete on their
 * next 404/410.
 */
import {
  isPushSupported,
  lookupExistingSubscription,
  unsubscribeFromPush,
} from '@myk9/notifications';
import { clearPushReleaseOwed, markPushReleaseOwed, readPushRelease } from '@/pushReleaseFlag';
import { claimPushSubscription } from '@/services/notifications/claimPushSubscription';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { supabase } from '@/services/database/supabaseClient';
import { useNotificationStore } from '@/store/notificationStore';

/** Sign-out must not hang on a dead network or a stuck push service. */
export const PUSH_RELEASE_STEP_TIMEOUT_MS = 3_000;

/** Resolves `undefined` when the step fails or outlasts the timeout. */
async function bounded<T>(step: () => PromiseLike<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(step()),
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

/** `null`: no worker, so nothing to release. `undefined`: could not ask. */
async function workerRegistration(): Promise<ServiceWorkerRegistration | null | undefined> {
  if (!isPushSupported()) return null;
  return bounded(async () => (await navigator.serviceWorker.getRegistration()) ?? null);
}

/** The account auth-js holds, anonymous ones included. Throws if storage will not say. */
function storedUser(): { id?: string; is_anonymous?: boolean } | null {
  const key = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
  const raw = window.localStorage.getItem(key);
  return raw ? ((JSON.parse(raw) as { user?: ReturnType<typeof storedUser> }).user ?? null) : null;
}

/**
 * Whether auth-js still holds an account. An expired token still counts (offline
 * it cannot refresh), and so does unreadable storage: a doubt never switches off
 * a signed-in user's alerts.
 */
function hasStoredAccount(): boolean {
  try {
    const user = storedUser();
    return !!user && user.is_anonymous !== true;
  } catch {
    return true;
  }
}

/**
 * Call before the sign-out, while the session can still delete the row. Returns
 * an undo for a sign-out that then fails and keeps the session. Never throws.
 */
export async function deleteDevicePushRow(): Promise<() => Promise<void>> {
  const nothingToUndo = async () => undefined;
  if (!(await workerRegistration())) return nothingToUndo;
  const lookup = await bounded(lookupExistingSubscription);
  if (lookup?.status !== 'subscribed') return nothingToUndo;
  const { subscription } = lookup;
  const deleted = await bounded(() =>
    supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', subscription.endpoint)
      .select('user_id')
  );
  // Only a row this account really had: a claim would otherwise take over
  // another's (a platform admin's delete can reach other people's rows).
  const departing = await bounded(async () => storedUser()?.id);
  if (!departing || !deleted?.data?.some(row => row.user_id === departing)) return nothingToUndo;
  return async () => {
    await bounded(() => claimPushSubscription(subscription));
  };
}

/** Popups already on screen carry the signed-out person's text. */
async function closeShownNotices(registration: ServiceWorkerRegistration): Promise<void> {
  const notices = await bounded(() => registration.getNotifications());
  notices?.forEach(notice => notice.close());
}

/**
 * Unsubscribes the browser once no account is signed in, or when an earlier
 * sign-out could not and nobody has claimed the subscription since. Never throws.
 */
export async function dropSignedOutDevicePush(): Promise<void> {
  const signedOut = !hasStoredAccount();
  if (!signedOut && (await bounded(readPushRelease)) !== 'owed') return;
  if (signedOut) await bounded(markPushReleaseOwed);

  const registration = await workerRegistration();
  if (registration === undefined) return;
  if (registration) await closeShownNotices(registration);
  const lookup = registration ? await bounded(lookupExistingSubscription) : { status: 'none' };
  if (lookup?.status === 'none') await bounded(clearPushReleaseOwed);
  if (lookup?.status !== 'subscribed') return;

  // Asked again: someone may have signed in and claimed it in the meantime.
  if (hasStoredAccount() && (await bounded(readPushRelease)) !== 'owed') return;
  if (await bounded(unsubscribeFromPush)) await bounded(clearPushReleaseOwed);
  try {
    useNotificationStore.getState().updatePreferences({ pushEnabled: false });
  } catch (error) {
    // Full storage must not stop a sign-out.
    console.error('Could not save the push preference:', error);
  }
}
