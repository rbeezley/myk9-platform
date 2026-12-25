import { readPersistedAuthUser } from '@/hooks/authSessionUser';

/**
 * MYK9-3556: which accounts signed out and still owe their show draft's removal. Kept apart from
 * the wizard, and loaded with the app, so a sign-out can note it even when the wizard cannot load.
 */

const PENDING_KEY = 'myk9show-wizard-draft-cleanup';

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
  savePendingAccounts([...pendingAccounts(), userId]);
}

export function isShowDraftCleanupPending(userId: string): boolean {
  return pendingAccounts().includes(userId);
}

export function clearShowDraftCleanupMark(userId: string): void {
  savePendingAccounts(pendingAccounts().filter(id => id !== userId));
}

/**
 * Once a cleanup has run, no signed-out account's draft is left on the device. An account that is
 * back keeps its mark: the cleanup spared its draft.
 */
export function settleShowDraftCleanupMarks(): void {
  savePendingAccounts(pendingAccounts().filter(isAccountSignedIn));
}
