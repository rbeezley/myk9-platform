/**
 * MYK9-3555: turns push back on when an account that had it on signs in to this
 * device again. Sign-out still removes the subscription (MYK9-3447).
 */
import {
  isPushSupported,
  lookupExistingSubscription,
  subscribeToPush,
  unsubscribeFromPush,
  type PushSubscriptionLookup,
} from '@myk9/notifications';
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
import { dismissRestorePushNotice, raiseRestorePushNotice } from './restorePushNotice';

/** `retry`: could not finish; try again later. */
export type RestoreOutcome = 'settled' | 'retry';

async function isStillSignedIn(userId: string): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id === userId;
}

/** Asked again after each wait: they may have signed out, or switched push off. */
async function isStillWanted(userId: string): Promise<boolean> {
  return (await isStillSignedIn(userId)) && hadPushOnThisDevice(userId);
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
  dismissRestorePushNotice();
}

/**
 * The message never subscribes. It sends the person to the Ring Alerts switch,
 * so only one place acts on a tap and a message left on screen cannot go stale.
 */
function raiseNotice(description: string, openSettings: () => void): void {
  raiseRestorePushNotice(description, { label: 'Open Settings', onClick: openSettings });
}

/** `refused` needs a tap or permission; `unreachable` is temporary. */
type TurnOnResult = 'on' | 'refused' | 'unreachable';

async function turnOn(userId: string, vapidKey: string): Promise<TurnOnResult> {
  let subscription;
  try {
    subscription = await subscribeToPush(vapidKey);
  } catch (error) {
    console.error('Could not subscribe to push:', error);
    // Only this one is about consent; a push service that is unreachable retries quietly.
    return (error as Error).name === 'NotAllowedError' ? 'refused' : 'unreachable';
  }
  // Checked first: the claim goes to whoever holds the session now.
  if (await isStillWanted(userId)) {
    const { error } = await claimPushSubscription(subscription);
    if (error) return 'unreachable';
  }
  if (await isStillWanted(userId)) {
    showPushOn(userId);
  } else if (await isStillSignedIn(userId)) {
    // Switched off in Settings meanwhile: take back the subscription made here.
    await unsubscribeFromPush();
  } else {
    // Signed out while the browser was answering. The first call may join a
    // release that looked before this subscription existed; the second sees it.
    await dropSignedOutDevicePush();
    await dropSignedOutDevicePush();
  }
  return 'on';
}

/**
 * MYK9-3560: a sign-out that could not unsubscribe leaves the next account with a
 * subscription that is not theirs: no row for it, and they never turned push on here.
 */
async function releaseLeftoverPush(
  userId: string,
  lookup: PushSubscriptionLookup
): Promise<RestoreOutcome> {
  // Asked again after the waits: they may have just turned push on.
  if (lookup.status !== 'subscribed' || hadPushOnThisDevice(userId)) return 'settled';
  if (!(await isStillSignedIn(userId))) return 'settled';
  return (await unsubscribeFromPush().catch(() => false)) ? 'settled' : 'retry';
}

export async function restoreDevicePush(
  userId: string,
  openSettings: () => void
): Promise<RestoreOutcome> {
  const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
  if (!vapidKey || !isPushSupported()) return 'settled';
  if (!navigator.onLine) return 'retry';

  // A sign-out a moment ago may still be unsubscribing.
  await whenDevicePushReleased();
  const lookup = await lookupExistingSubscription();
  // The service worker is not up yet, or never will be. Do not wait on it.
  if (lookup.status === 'unavailable') return 'retry';
  const hasRow = await hasServerRow(userId, lookup);
  // A failed read is not proof of "no row".
  if (hasRow === null) return 'retry';
  // Restores only an account that turned push on here itself. A server row is not
  // proof: Settings claims whatever subscription the browser holds.
  if (!hadPushOnThisDevice(userId)) {
    return hasRow ? 'settled' : releaseLeftoverPush(userId, lookup);
  }

  // Turned off for the whole account, here or on another device.
  const optedIn = await serverPushEnabled(userId);
  if (optedIn === undefined) return 'retry';
  if (!(await isStillWanted(userId))) return 'settled';
  if (optedIn === false) {
    useNotificationStore.getState().updatePreferences({ pushEnabled: false });
    dismissRestorePushNotice();
    return 'settled';
  }

  if (Notification.permission === 'denied') {
    // Said once: the account is forgotten, so there is no prompt loop.
    forgetPushOnThisDevice(userId);
    raiseNotice(
      'Notifications are blocked. Allow them in your browser or phone settings, then turn them on in Settings.',
      openSettings
    );
    return 'settled';
  }
  if (hasRow) {
    // Not claimed again: a claim clears the row's ringside routing.
    showPushOn(userId);
    return 'settled';
  }
  const result = Notification.permission === 'granted' ? await turnOn(userId, vapidKey) : 'refused';
  if (result === 'on') return 'settled';
  // Said once. A temporary failure is not something Settings can answer.
  if (result === 'refused' && !wasAskedToTurnPushOn(userId)) {
    markAskedToTurnPushOn(userId);
    raiseNotice('They were on the last time you signed in here.', openSettings);
  }
  return 'retry';
}
