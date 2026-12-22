/**
 * MYK9-3064 (Codex PR 5309 r1): whether this device last saw a show require club waivers. Kept
 * across sessions so an offline desk still knows a waiver show after the query cache is gone,
 * and asks to reconnect instead of keying an entry the server would refuse when it files.
 */
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';
import type { ShowWaiver } from './clubWaivers';

const keyFor = (showId: string) => `myk9.showWaiversRequired.v1.${showId}`;
/**
 * MYK9-3109: the waivers themselves, so an offline desk can show the ticks. Their text can belong
 * to a draft show only its managers may read, so the copy is kept per account (the judge list's
 * pattern) and cleared on sign-out.
 */
const LIST_PREFIX = 'myk9.showWaivers.v1:';

/** The signed-in account's key. Capture it before an await so a late read cannot land under the next account. */
export function showWaiverListKey(showId: string): string | null {
  const userId = readPersistedAuthUserId();
  return userId ? `${LIST_PREFIX}${userId}:${showId}` : null;
}

/** true / false as last read online on this device; null when never read here. */
export function knownShowRequiresWaivers(showId: string): boolean | null {
  try {
    const raw = window.localStorage.getItem(keyFor(showId));
    if (raw === '1') return true;
    if (raw === '0') return false;
    return null;
  } catch {
    return null;
  }
}

export function rememberShowRequiresWaivers(showId: string, required: boolean): void {
  try {
    window.localStorage.setItem(keyFor(showId), required ? '1' : '0');
  } catch {
    // Storage full or blocked: the server still refuses an uncovered entry when it files.
  }
}

/** The whole list, as just read from the server, for the account `key` named before the read. */
export function rememberShowWaivers(
  showId: string,
  waivers: readonly ShowWaiver[],
  key: string | null
): void {
  rememberShowRequiresWaivers(showId, waivers.length > 0);
  if (!key || showWaiverListKey(showId) !== key) return;
  try {
    // Removed first: if the new list does not fit, the desk must reconnect, not tick an old one.
    window.localStorage.removeItem(key);
    if (waivers.length > 0) window.localStorage.setItem(key, JSON.stringify(waivers));
  } catch {
    // No copy: an offline desk asks to reconnect.
  }
}

/** Drop every account's copy (sign-out). */
export function clearShowWaiverCopies(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(LIST_PREFIX)) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

function isShowWaiver(value: unknown): value is ShowWaiver {
  const row = value as Partial<ShowWaiver> | null;
  return (
    typeof row?.waiverId === 'string' &&
    typeof row.versionId === 'string' &&
    typeof row.version === 'number' &&
    typeof row.title === 'string' &&
    typeof row.body === 'string'
  );
}

/** The list as last read online on this device; null when none is saved or it cannot be read. */
export function knownShowWaiverList(showId: string): ShowWaiver[] | null {
  const key = showWaiverListKey(showId);
  if (!key || knownShowRequiresWaivers(showId) !== true) return null;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    return Array.isArray(parsed) && parsed.length > 0 && parsed.every(isShowWaiver) ? parsed : null;
  } catch {
    return null;
  }
}

/** The device's own connectivity: TanStack's flag starts online on a cold offline boot. */
export function deviceIsOffline(isOnline: boolean): boolean {
  return !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
}
