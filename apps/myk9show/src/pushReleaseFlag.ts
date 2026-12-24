/**
 * MYK9-3545: remembers that this browser's push subscription belongs to someone
 * who signed out and has not been removed yet. Kept in Cache Storage because the
 * page writes it and the service worker reads it. Import-free for the worker.
 */
const CACHE_NAME = 'myk9-push-release';
const FLAG_URL = '/__push-release-owed';

export async function markPushReleaseOwed(): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(FLAG_URL, new Response('1'));
}

export async function clearPushReleaseOwed(): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  await cache.delete(FLAG_URL);
}

/** Never throws: a browser that cannot say keeps its ordinary behaviour. */
export async function isPushReleaseOwed(): Promise<boolean> {
  try {
    const cache = await caches.open(CACHE_NAME);
    return !!(await cache.match(FLAG_URL));
  } catch {
    return false;
  }
}

/**
 * The service worker's half: a push that arrives while the release is owed shows
 * a notice with no private text, then drops the subscription.
 */
export async function presentReleasedPush(worker: {
  showNeutralNotice: () => Promise<void>;
  getSubscription: () => Promise<{ unsubscribe: () => Promise<boolean> } | null>;
}): Promise<void> {
  await worker.showNeutralNotice();
  const subscription = await worker.getSubscription();
  if (!subscription || (await subscription.unsubscribe())) await clearPushReleaseOwed();
}
