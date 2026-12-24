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

/** Said once: the account is forgotten, so there is no prompt loop. */
function tellBlocked(userId: string): void {
  forgetPushOnThisDevice(userId);
  raiseRestorePushNotice(
    'Notifications are blocked. Allow them in your browser or phone settings, then turn on push notifications in Settings.'
  );
}

function askToTurnOn(userId: string): void {
  markAskedToTurnPushOn(userId);
  raiseRestorePushNotice('They were on the last time you signed in here.', {
    label: 'Turn alerts back on',
    onClick: () => void turnOnFromTap(userId),
  });
}

/** `refused` by the browser may need a tap; `unreachable` is the server. */
type TurnOnResult = 'on' | 'refused' | 'unreachable';

async function turnOn(userId: string, vapidKey: string): Promise<TurnOnResult> {
  let subscription;
  try {
    subscription = await subscribeToPush(vapidKey);
  } catch (error) {
    console.error('Could not subscribe to push:', error);
    return 'refused';
  }
  // Checked first: the claim goes to whoever holds the session now.
  if (await isStillSignedIn(userId)) {
    const { error } = await claimPushSubscription(subscription);
    if (error) return 'unreachable';
  }
  if (await isStillSignedIn(userId)) {
    showPushOn(userId);
  } else {
    // Signed out while the browser was answering. The first call may join a
    // release that looked before this subscription existed; the second sees it.
    await dropSignedOutDevicePush();
    await dropSignedOutDevicePush();
  }
  return 'on';
}

/**
 * The button only gets the browser's consent. Everything else is decided by the
 * same pass as at sign-in, so a message left on screen cannot act on an old choice.
 */
async function turnOnFromTap(userId: string): Promise<void> {
  const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string;
  // First things in the tap: iPhone only allows both for a tap.
  if (Notification.permission === 'default') {
    await useNotificationStore.getState().requestPermission();
  }
  if (Notification.permission === 'granted' && hadPushOnThisDevice(userId)) {
    await subscribeToPush(vapidKey).catch(() => undefined);
  }
  if (!(await isStillSignedIn(userId))) return;
  const outcome = await restoreDevicePush(userId, { tapped: true }).catch(() => 'retry' as const);
  // A tap that did not finish is never silent.
  if (outcome === 'retry' && hadPushOnThisDevice(userId)) askToTurnOn(userId);
}

export async function restoreDevicePush(
  userId: string,
  { tapped = false }: { tapped?: boolean } = {}
): Promise<RestoreOutcome> {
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
  if (!(await isStillSignedIn(userId))) return 'settled';
  if (optedIn === false) {
    dismissRestorePushNotice();
    return 'settled';
  }

  if (Notification.permission === 'denied') {
    tellBlocked(userId);
    return 'settled';
  }
  if (hasRow) {
    // Not claimed again: a claim clears the row's ringside routing.
    showPushOn(userId);
    return 'settled';
  }
  const result = Notification.permission === 'granted' ? await turnOn(userId, vapidKey) : 'refused';
  if (result === 'on') return 'settled';
  // Said once. A server failure is not something a tap can answer.
  if (result === 'refused' && (tapped || !wasAskedToTurnPushOn(userId))) askToTurnOn(userId);
  return 'retry';
}
