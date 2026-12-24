/**
 * MYK9-3447: tells the service worker that this device signed out, so a push
 * that still arrives shows no private text, even with no page open to finish the
 * unsubscribe. Cache Storage is what both sides can read. Import-free: the worker
 * uses it.
 */
const CACHE = 'myk9-push-state';
const KEY = '/__push-signed-out';

export async function setPushSignedOut(signedOut: boolean): Promise<void> {
  try {
    const cache = await caches.open(CACHE);
    if (signedOut) await cache.put(KEY, new Response('1'));
    else await cache.delete(KEY);
  } catch {
    // No Cache Storage: the unsubscribe is then the only protection.
  }
}

/** `false` when it cannot be read: a doubt never hides a signed-in user's alerts. */
export async function isPushSignedOut(): Promise<boolean> {
  try {
    return !!(await (await caches.open(CACHE)).match(KEY));
  } catch {
    return false;
  }
}
