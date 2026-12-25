import { useWizardStore } from './wizardStore';
import type { DebouncedPersistStorage } from './wizardStorage';
import {
  clearShowDraftCleanupMark,
  settleShowDraftCleanupMarks,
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
 * Sign-out cleanup: removes a draft whose account is no longer signed in on this device, from
 * memory and from disk. A tab that runs this late leaves the next account's draft (MYK9-3556).
 */
export async function clearWizardDraft(): Promise<void> {
  // Absent when no device storage could be opened.
  const persist = (useWizardStore as { persist?: typeof useWizardStore.persist }).persist;
  // A read still in flight would otherwise land after the reset and bring the draft back.
  if (persist && !persist.hasHydrated()) await persist.rehydrate();
  const { storage, name } = persist?.getOptions() ?? {};
  // Writes or refuses what this tab still holds, so the read below is what the device holds.
  await (storage as DebouncedPersistStorage<unknown> | undefined)?.flush();
  const saved = storage && name ? await storage.getItem(name) : null;

  const { ownerId } = useWizardStore.getState();
  // Keeps the owner's name on the emptied wizard, so its write is refused.
  if (ownerId && !isAccountSignedIn(ownerId)) resetForOwner(ownerId);
  if (storage && name && saved) {
    const savedOwner = (saved.state as { ownerId?: string | null }).ownerId;
    // After the reset: this also drops the debounced write the reset queued.
    if (!savedOwner || !isAccountSignedIn(savedOwner)) await storage.removeItem(name);
  }
  settleShowDraftCleanupMarks();
}
