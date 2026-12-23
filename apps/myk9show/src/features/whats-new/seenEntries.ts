/**
 * Which "What's new" entries this device has seen (MYK9-3141). Per device, not per account:
 * the list is for reading, and the dot is a hint, so nothing is stored on the server.
 */
const STORAGE_KEY = 'myk9-whats-new-seen';
const listeners = new Set<() => void>();

/** The raw stored value, stable between writes so `useSyncExternalStore` can compare it. */
export function readSeenSnapshot(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/** `null` when this device has never opened the page. */
export function parseSeenIds(snapshot: string): ReadonlySet<string> | null {
  if (!snapshot) return null;
  try {
    const parsed: unknown = JSON.parse(snapshot);
    return Array.isArray(parsed) ? new Set(parsed.filter(id => typeof id === 'string')) : null;
  } catch {
    return null;
  }
}

export function markSeen(ids: readonly string[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Storage blocked: the dot stays, which costs nothing but the hint.
    return;
  }
  listeners.forEach(listener => listener());
}

export function subscribeSeen(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
