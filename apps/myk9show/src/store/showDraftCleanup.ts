import { readPersistedAuthUser } from '@/hooks/authSessionUser';

/**
 * MYK9-3556: accounts that signed out and whose show draft the wizard has not yet dropped for
 * itself. Kept apart from the wizard, and loaded with the app, so a sign-out can note it even
 * when the wizard cannot load. A cleanup never clears a mark: it cannot prove the draft is gone
 * (the device storage hides read errors), and a spare mark only empties an already empty wizard.
 */

const PENDING_KEY = 'myk9show-wizard-draft-cleanup';
// Only the wizard clears a mark, so accounts that never open it are trimmed oldest first.
const MAX_PENDING = 20;

/** From the stored session every tab shares; none when the browser blocks storage. */
export function signedInAccountId(): string | undefined {
  try {
    return readPersistedAuthUser()?.id;
  } catch {
    return undefined;
  }
}

export function isAccountSignedIn(userId: string): boolean {
  return signedInAccountId() === userId;
}

function pendingAccounts(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function savePendingAccounts(ids: string[]): void {
  try {
    if (ids.length) localStorage.setItem(PENDING_KEY, JSON.stringify(ids));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage unavailable: the cleanup still runs, and sign-out completes.
  }
}

/** A sign-out that reaches a tab after the account is back again is old news. */
export function markShowDraftSignedOut(userId: string): void {
  if (isAccountSignedIn(userId) || isShowDraftCleanupPending(userId)) return;
  savePendingAccounts([...pendingAccounts(), userId].slice(-MAX_PENDING));
}

export function isShowDraftCleanupPending(userId: string): boolean {
  return pendingAccounts().includes(userId);
}

export function clearShowDraftCleanupMark(userId: string): void {
  savePendingAccounts(pendingAccounts().filter(id => id !== userId));
}
