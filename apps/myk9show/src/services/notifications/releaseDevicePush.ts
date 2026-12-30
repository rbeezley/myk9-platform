/**
 * MYK9-3447: signing out turns off this device's push notifications.
 *
 * The server row can only be deleted while the session is live, so that happens
 * before the sign-out. The browser is unsubscribed once the session is gone, and
 * again on the next start if that did not work. A row left behind points at a
 * dead endpoint, which the push senders delete on their next 404/410.
 */
import {
  isPushSupported,
  lookupExistingSubscription,
  unsubscribeFromPush,
} from '@myk9/notifications';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { supabase } from '@/services/database/supabaseClient';
import { useNotificationStore } from '@/store/notificationStore';
import { noteRingAlertsEnded, noteRingAlertsSignOut } from './ringAlertsOffNotice';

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

/** This device's endpoint, or nothing. Without a worker there is none to ask about. */
async function deviceEndpoint(): Promise<string | undefined> {
  if (!isPushSupported()) return undefined;
  if (!(await bounded(() => navigator.serviceWorker.getRegistration()))) return undefined;
  const lookup = await bounded(lookupExistingSubscription);
  return lookup?.status === 'subscribed' ? lookup.subscription.endpoint : undefined;
}

/**
 * Whether auth-js still holds an account. An expired token still counts (offline
 * it cannot refresh), and so does unreadable storage: a doubt never switches off
 * a signed-in user's alerts.
 */
export function hasStoredAccount(): boolean {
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

/**
 * MYK9-3817: a subscription can outlive alerts that are off (claim failed, or
 * switched off for the account), so the switch's own setting is asked too.
 */
function alertsSwitchedOn(): boolean {
  try {
    // Read from storage: another open tab may have switched alerts since this one loaded.
    const saved = JSON.parse(
      window.localStorage.getItem('myk9-notification-preferences') ?? 'null'
    );
    const value: unknown = saved?.state?.preferences?.pushEnabled;
    if (typeof value === 'boolean') return value;
  } catch {
    // Unreadable storage: this tab's copy is the best there is.
  }
  return useNotificationStore.getState().preferences.pushEnabled;
}

/** Whether ring alerts can reach this device now. Never throws. */
export async function isDevicePushOn(): Promise<boolean> {
  return alertsSwitchedOn() && !!(await deviceEndpoint());
}

/** Call before the sign-out, while the session can still delete the row. Never throws. */
export async function deleteDevicePushRow(): Promise<void> {
  const endpoint = await deviceEndpoint();
  if (!endpoint) return;
  // MYK9-3817: recorded before the session goes, so it is not read as an expired one.
  if (alertsSwitchedOn()) noteRingAlertsSignOut();
  await bounded(() => supabase.from('push_subscriptions').delete().eq('endpoint', endpoint));
}

/** Popups already on screen carry the signed-out person's text (MYK9-3545). */
async function closeShownNotices(): Promise<void> {
  if (!isPushSupported()) return;
  await bounded(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const notices = await registration?.getNotifications();
    notices?.forEach(notice => notice.close());
  });
}

async function releaseBrowserPush(): Promise<void> {
  await closeShownNotices();
  if (!(await deviceEndpoint())) return;
  // Asked again: someone may have signed in while the browser was answering.
  if (hasStoredAccount()) return;
  if (alertsSwitchedOn()) noteRingAlertsEnded();
  await bounded(unsubscribeFromPush);
  // Again: a push can land while the browser is still subscribed.
  if (!hasStoredAccount()) await closeShownNotices();
  try {
    useNotificationStore.getState().updatePreferences({ pushEnabled: false });
  } catch (error) {
    // Full storage must not stop a sign-out.
    console.error('Could not save the push preference:', error);
  }
}

let releasing: Promise<void> | undefined;

/** Resolves once a release that is already running has finished. */
export function whenDevicePushReleased(): Promise<void> {
  return releasing ?? Promise.resolve();
}

/**
 * Unsubscribes the browser once no account is signed in. Never throws. Sign-out
 * and the auth listeners all ask at once, so overlapping callers share one run.
 */
export function dropSignedOutDevicePush(): Promise<void> {
  if (hasStoredAccount()) return Promise.resolve();
  releasing ??= releaseBrowserPush().finally(() => {
    releasing = undefined;
  });
  return releasing;
}
