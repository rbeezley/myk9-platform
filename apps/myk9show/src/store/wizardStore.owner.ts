import { useWizardStore } from './wizardStore';
import type { DebouncedPersistStorage } from './wizardStorage';
import {
  clearShowDraftCleanupMark,
  isAccountSignedIn,
  isShowDraftCleanupPending,
} from './showDraftCleanup';

/**
 * MYK9-3511: the new-show draft is saved on the device, and more than one account can use one
 * browser. It belongs to the account that wrote it.
 */

/** Empties the wizard, including a draft set aside for an edit visit, and names its owner. */
function resetForOwner(ownerId: string | null): void {
  useWizardStore.setState({ ownerId, parkedCreateDraft: null, parkedSuggestedShowName: null });
  useWizardStore.getState().resetWizard();
}

/**
 * Hands the wizard to this account. A draft another account left, one saved with no owner, or
 * one a sign-out should have removed is dropped. Call only once the saved draft has been read.
 */
export function claimWizardDraft(userId: string): void {
  const missedCleanup = isShowDraftCleanupPending(userId);
  // First, so the reset's own notification finds nothing pending.
  if (missedCleanup) clearShowDraftCleanupMark(userId);
  if (missedCleanup || useWizardStore.getState().ownerId !== userId) resetForOwner(userId);
}

/**
 * Sign-out cleanup. It never writes: this tab's copy predates the sign-out, and the device
 * storage answers a failed read with "nothing there". It empties the tab, removes a stored draft
 * only once it has read one whose account is signed out, and reloads one whose account is signed
 * in (a tab that runs late, MYK9-3556).
 */
export async function clearWizardDraft(): Promise<void> {
  // Absent when no device storage could be opened.
  const persist = (useWizardStore as { persist?: typeof useWizardStore.persist }).persist;
  // A read still in flight would otherwise land after the reset and bring the draft back.
  if (persist && !persist.hasHydrated()) await persist.rehydrate();
  const { storage: persistStorage, name = '' } = persist?.getOptions() ?? {};
  const storage = persistStorage as DebouncedPersistStorage<unknown> | undefined;
  storage?.discard(name);
  const saved = await storage?.getItem(name);
  const savedOwner = (saved?.state as { ownerId?: string | null } | undefined)?.ownerId;
  const keptOwner = savedOwner && isAccountSignedIn(savedOwner) ? savedOwner : null;

  resetForOwner(keptOwner ?? useWizardStore.getState().ownerId ?? null);
  // Drops the write the reset queued.
  storage?.discard(name);
  if (keptOwner) await persist?.rehydrate();
  else if (saved) await storage?.removeItem(name);
}
