/**
 * MYK9-3064 (Codex PR 5309 r1): whether this device last saw a show require club waivers. Kept
 * across sessions so an offline desk still knows a waiver show after the query cache is gone,
 * and asks to reconnect instead of keying an entry the server would refuse when it files.
 */
import type { ShowWaiver } from './clubWaivers';

const keyFor = (showId: string) => `myk9.showWaiversRequired.v1.${showId}`;
/** MYK9-3109: the waivers themselves, so an offline desk can show the ticks. */
const listKeyFor = (showId: string) => `myk9.showWaivers.v1.${showId}`;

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

/** The whole list, as just read from the server. */
export function rememberShowWaivers(showId: string, waivers: readonly ShowWaiver[]): void {
  rememberShowRequiresWaivers(showId, waivers.length > 0);
  try {
    if (waivers.length === 0) window.localStorage.removeItem(listKeyFor(showId));
    else window.localStorage.setItem(listKeyFor(showId), JSON.stringify(waivers));
  } catch {
    // No copy: an offline desk asks to reconnect.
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
  if (knownShowRequiresWaivers(showId) !== true) return null;
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(listKeyFor(showId)) ?? 'null');
    return Array.isArray(parsed) && parsed.length > 0 && parsed.every(isShowWaiver) ? parsed : null;
  } catch {
    return null;
  }
}

/** The device's own connectivity: TanStack's flag starts online on a cold offline boot. */
export function deviceIsOffline(isOnline: boolean): boolean {
  return !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
}
