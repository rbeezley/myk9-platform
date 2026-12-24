/**
 * MYK9-3555: which accounts had push on on this device. Kept through sign-out so
 * the same account gets its alerts back; only turning push off removes an id.
 * Holds account ids and nothing else.
 */
export const PUSH_ACCOUNTS_STORAGE_KEY = 'myk9-push-accounts';
/** Accounts already shown "turn alerts back on", so it is not repeated. */
const ASKED_STORAGE_KEY = 'myk9-push-asked';

function read(key: string): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function set(key: string, userId: string, on: boolean): void {
  const ids = read(key);
  if (ids.includes(userId) === on) return;
  try {
    const next = on ? [...ids, userId] : ids.filter(id => id !== userId);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch (error) {
    // Full storage must not break turning push on or off.
    console.error('Could not remember the push choice:', error);
  }
}

export function hadPushOnThisDevice(userId: string): boolean {
  return read(PUSH_ACCOUNTS_STORAGE_KEY).includes(userId);
}

export function rememberPushOnThisDevice(userId: string): void {
  set(PUSH_ACCOUNTS_STORAGE_KEY, userId, true);
  set(ASKED_STORAGE_KEY, userId, false);
}

export function forgetPushOnThisDevice(userId: string): void {
  set(PUSH_ACCOUNTS_STORAGE_KEY, userId, false);
  set(ASKED_STORAGE_KEY, userId, false);
}

export function wasAskedToTurnPushOn(userId: string): boolean {
  return read(ASKED_STORAGE_KEY).includes(userId);
}

export function markAskedToTurnPushOn(userId: string): void {
  set(ASKED_STORAGE_KEY, userId, true);
}
