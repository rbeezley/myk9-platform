/**
 * MYK9-3677 — carries a typed show code across the sign-out reload, so the person does not type
 * it twice. Session storage, not the URL: a staff code must not land in browser history.
 */
const KEY = 'myk9:passcode-handoff';
const MAX_AGE_MS = 5 * 60_000;

export function stashPasscodeForSignOut(passcode: string): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ passcode, at: Date.now() }));
  } catch {
    // Storage refused: they type the code again.
  }
}

/** Reads without removing, so a double-run state initializer sees the same answer. */
export function readHandedOffPasscode(): string | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const { passcode, at } = JSON.parse(raw) as { passcode?: unknown; at?: unknown };
    if (typeof passcode !== 'string' || typeof at !== 'number') return null;
    return Date.now() - at <= MAX_AGE_MS ? passcode : null;
  } catch {
    return null;
  }
}

export function clearHandedOffPasscode(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
