/**
 * MYK9-3447: a signed-out device must stop showing that account's pushes.
 *
 * The server row can only be deleted while the session is live, so sign-out
 * does it first. The browser unsubscribe needs no session: a marker is written
 * before the work starts and cleared only once the browser holds no
 * subscription, so an interrupted or failed release is retried on the next
 * start. A row left behind (offline) points at a dead endpoint, which the push
 * senders delete on their next 404/410.
 */
import {
  isPushSupported,
  lookupExistingSubscription,
  unsubscribeFromPush,
} from '@myk9/notifications';
import { supabase } from '@/services/database/supabaseClient';
import { useNotificationStore } from '@/store/notificationStore';

const PENDING_KEY = 'myk9-push-release-pending';

/** Sign-out must not hang on a dead network or a stuck push service. */
export const PUSH_RELEASE_STEP_TIMEOUT_MS = 3_000;

function isPending(): boolean {
  try {
    return localStorage.getItem(PENDING_KEY) !== null;
  } catch {
    return false;
  }
}

function setPending(pending: boolean): void {
  try {
    if (pending) localStorage.setItem(PENDING_KEY, '1');
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage blocked: the release still runs, only the retry is lost.
  }
}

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

async function dropSubscription(): Promise<boolean> {
  try {
    const lookup = await bounded(lookupExistingSubscription());
    // Could not ask: stay pending rather than assume there is none.
    if (!lookup || lookup.status === 'unavailable') return false;
    if (lookup.status === 'subscribed') {
      // RLS limits the delete to the caller's own row.
      await bounded(
        supabase.from('push_subscriptions').delete().eq('endpoint', lookup.subscription.endpoint)
      );
      if ((await bounded(unsubscribeFromPush())) !== true) return false;
    }
    setPending(false);
    return true;
  } catch (error) {
    console.error('Could not remove the push subscription:', error);
    return false;
  }
}

let inFlight: Promise<boolean> | null = null;

/** One release at a time, so a late one cannot drop what a newer caller creates. */
function release(): Promise<boolean> {
  inFlight ??= dropSubscription().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** Call while the session is still live. Never throws. */
export async function releaseDevicePushSubscription(): Promise<void> {
  if (!isPushSupported()) return;
  setPending(true);
  try {
    useNotificationStore.getState().updatePreferences({ pushEnabled: false });
  } catch (error) {
    // Full storage must not stop a sign-out.
    console.error('Could not save the push preference:', error);
  }
  await release();
}

/**
 * Finishes a release that sign-out could not complete. Never throws. `false`
 * means the old subscription may still be there, so nothing may claim it.
 */
export async function releasePendingDevicePush(): Promise<boolean> {
  return isPending() ? release() : true;
}
