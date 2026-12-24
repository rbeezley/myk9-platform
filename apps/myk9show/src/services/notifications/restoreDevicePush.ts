/**
 * MYK9-3555: turns push back on when an account that had it on signs in to this
 * device again. Sign-out still removes the subscription (MYK9-3447).
 */
import {
  isPushSupported,
  lookupExistingSubscription,
  subscribeToPush,
  type PushSubscriptionLookup,
} from '@myk9/notifications';
import { notifications } from '@/lib/notifications';
import { supabase } from '@/services/database/supabaseClient';
import { useNotificationStore } from '@/store/notificationStore';
import { claimPushSubscription, serverPushEnabled } from './pushClaim';
import {
  forgetPushOnThisDevice,
  hadPushOnThisDevice,
  markAskedToTurnPushOn,
  rememberPushOnThisDevice,
  wasAskedToTurnPushOn,
} from './pushOnThisDevice';
import { dropSignedOutDevicePush, whenDevicePushReleased } from './releaseDevicePush';

// A new id each time: a toast re-raised under a dismissed one may not show.
let noticeId: string | undefined;
let notices = 0;

export function dismissRestorePushNotice(): void {
  if (noticeId) notifications.dismissById(noticeId);
}

function raiseNotice(description: string, action?: { label: string; onClick: () => void }): void {
  dismissRestorePushNotice();
  noticeId = `restore-device-push-${++notices}`;
  notifications.warning('Ring alerts are off on this device', {
    id: noticeId,
    description,
    duration: Infinity,
    ...(action ? { action } : {}),
  });
}

/** `retry`: the server could not be asked; try again when back online. */
export type RestoreOutcome = 'settled' | 'retry';

async function isStillSignedIn(userId: string): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id === userId;
}

/** Whether this account already holds the server row for this subscription. */
async function hasServerRow(
  userId: string,
  lookup: PushSubscriptionLookup
): Promise<boolean | null> {
  if (lookup.status !== 'subscribed') return false;
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('endpoint')
    .eq('user_id', userId)
    .eq('endpoint', lookup.subscription.endpoint)
    .maybeSingle();
  if (error) return null;
  return !!data;
}

function showPushOn(userId: string): void {
  rememberPushOnThisDevice(userId);
  useNotificationStore.getState().updatePreferences({ pushEnabled: true });
}

/** Said once: the account is forgotten, so there is no prompt loop. */
function tellBlocked(userId: string): void {
  forgetPushOnThisDevice(userId);
  raiseNotice(
    'Notifications are blocked. Allow them in your browser or phone settings, then turn on push notifications in Settings.'
  );
}

function askToTurnOn(userId: string, vapidKey: string): void {
  raiseNotice('They were on the last time you signed in here.', {
    label: 'Turn alerts back on',
    onClick: () => void turnOnFromTap(userId, vapidKey),
  });
}

/** Subscribes and claims the device. False when the browser or server refused. */
async function turnOn(userId: string, vapidKey: string): Promise<boolean> {
  try {
    const subscription = await subscribeToPush(vapidKey);
    // Checked first: the claim goes to whoever holds the session now.
    if (await isStillSignedIn(userId)) {
      const { error } = await claimPushSubscription(subscription);
      if (error) return false;
    }
    if (await isStillSignedIn(userId)) {
      showPushOn(userId);
      return true;
    }
    // Signed out while the browser was answering. The first call may join a
    // release that looked before this subscription existed; the second sees it.
    await dropSignedOutDevicePush();
    await dropSignedOutDevicePush();
    return true;
  } catch (error) {
    console.error('Could not turn push back on:', error);
    return false;
  }
}

async function turnOnFromTap(userId: string, vapidKey: string): Promise<void> {
  // First thing in the tap: iPhone only shows the permission prompt for a tap.
  if (Notification.permission === 'default') {
    await useNotificationStore.getState().requestPermission();
  }
  if (!(await isStillSignedIn(userId))) return;
  if (Notification.permission === 'denied') return tellBlocked(userId);
  if (Notification.permission !== 'granted' || !(await turnOn(userId, vapidKey))) {
    askToTurnOn(userId, vapidKey);
  }
}

export async function restoreDevicePush(userId: string): Promise<RestoreOutcome> {
  const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
  if (!vapidKey || !isPushSupported()) return 'settled';
  if (!navigator.onLine) return 'retry';

  // A sign-out a moment ago may still be unsubscribing.
  await whenDevicePushReleased();
  let lookup = await lookupExistingSubscription();
  if (lookup.status === 'unavailable') {
    // A slow first load: asking again once the worker is up avoids claiming blind.
    await navigator.serviceWorker.ready;
    lookup = await lookupExistingSubscription();
  }
  const hasRow = await hasServerRow(userId, lookup);
  if (hasRow === null) return 'retry';

  if (!hadPushOnThisDevice(userId)) {
    // Push turned on before this device kept a list: the server row proves it.
    if (hasRow) rememberPushOnThisDevice(userId);
    return 'settled';
  }

  // Turned off for the whole account, here or on another device.
  const optedIn = await serverPushEnabled(userId);
  if (optedIn === undefined) return 'retry';
  if (optedIn === false || !(await isStillSignedIn(userId))) return 'settled';

  if (Notification.permission === 'denied') {
    tellBlocked(userId);
  } else if (hasRow) {
    // Not claimed again: a claim clears the row's ringside routing.
    showPushOn(userId);
  } else if (Notification.permission !== 'granted' || !(await turnOn(userId, vapidKey))) {
    // Said once. Later starts keep trying quietly.
    if (!wasAskedToTurnPushOn(userId)) {
      markAskedToTurnPushOn(userId);
      askToTurnOn(userId, vapidKey);
    }
  }
  return 'settled';
}
