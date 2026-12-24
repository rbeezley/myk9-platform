import { useWizardStore } from './wizardStore';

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
 * Hands the wizard to this account. A draft another account left, or one saved with no owner,
 * is dropped. Call only once the saved draft has been read.
 */
export function claimWizardDraft(userId: string): void {
  if (useWizardStore.getState().ownerId !== userId) resetForOwner(userId);
}

/** Removes the draft from this device (sign-out). */
export async function clearWizardDraft(): Promise<void> {
  // Absent when no device storage could be opened.
  const persist = (useWizardStore as { persist?: typeof useWizardStore.persist }).persist;
  // A read still in flight would otherwise land after the reset and bring the draft back.
  if (persist && !persist.hasHydrated()) await persist.rehydrate();
  resetForOwner(null);
  // After the reset: this also drops the debounced write the reset queued.
  const { storage, name } = persist?.getOptions() ?? {};
  if (storage && name) await storage.removeItem(name);
}
