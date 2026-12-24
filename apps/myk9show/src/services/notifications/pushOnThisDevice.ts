/**
 * MYK9-3555: which accounts had push on on this device. Kept through sign-out so
 * the same account gets its alerts back; only turning push off removes an id.
 * Holds account ids and nothing else.
 */
export const PUSH_ACCOUNTS_STORAGE_KEY = 'myk9-push-accounts';

function read(): string[] {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(PUSH_ACCOUNTS_STORAGE_KEY) ?? '[]'
    );
    return Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function write(ids: string[]): void {
  try {
    window.localStorage.setItem(PUSH_ACCOUNTS_STORAGE_KEY, JSON.stringify(ids));
  } catch (error) {
    // Full storage must not break turning push on or off.
    console.error('Could not remember the push choice:', error);
  }
}

export function hadPushOnThisDevice(userId: string): boolean {
  return read().includes(userId);
}

export function rememberPushOnThisDevice(userId: string): void {
  if (!hadPushOnThisDevice(userId)) write([...read(), userId]);
}

export function forgetPushOnThisDevice(userId: string): void {
  if (hadPushOnThisDevice(userId)) write(read().filter(id => id !== userId));
}
