/**
 * MYK9-3545: remembers that this browser's push subscription belongs to someone
 * who signed out and has not been removed yet. Kept in Cache Storage because the
 * page writes it and the service worker reads it. Import-free for the worker.
 */
const CACHE_NAME = 'myk9-push-release';
const FLAG_URL = '/__push-release-owed';

/** `unknown`: storage would not answer. Never read it as nothing owed. */
export type PushReleaseState = 'owed' | 'clear' | 'unknown';

/** A new stamp each time, so a claim can tell a later sign-out from the one it saw. */
export async function markPushReleaseOwed(): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(FLAG_URL, new Response(`${Date.now()}-${Math.random()}`));
}

export async function clearPushReleaseOwed(): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  await cache.delete(FLAG_URL);
}

/** The current stamp, or `null` when nothing is owed. Throws if storage will not say. */
export async function readPushReleaseStamp(): Promise<string | null> {
  const cache = await caches.open(CACHE_NAME);
  const entry = await cache.match(FLAG_URL);
  return entry ? entry.text() : null;
}

export async function readPushRelease(): Promise<PushReleaseState> {
  try {
    return (await readPushReleaseStamp()) === null ? 'clear' : 'owed';
  } catch {
    return 'unknown';
  }
}

/**
 * The service worker's half: a push that arrives while the release is owed shows
 * a notice with no private text, then drops the subscription. When storage
 * would not say, the subscription stays and only the text is withheld.
 */
export async function presentReleasedPush(
  state: 'owed' | 'unknown',
  worker: {
    showNeutralNotice: () => Promise<void>;
    getSubscription: () => Promise<{ unsubscribe: () => Promise<boolean> } | null>;
  }
): Promise<void> {
  await worker.showNeutralNotice();
  if (state === 'unknown') return;
  const subscription = await worker.getSubscription();
  if (!subscription || (await subscription.unsubscribe())) await clearPushReleaseOwed();
}
