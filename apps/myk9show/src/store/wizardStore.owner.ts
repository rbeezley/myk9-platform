import { useWizardStore, type WizardState } from './wizardStore';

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

type JudgeDetails = WizardState['judgeDetails'];

// Absent when no device storage could be opened.
const persistApi = () => (useWizardStore as { persist?: typeof useWizardStore.persist }).persist;

let reading: Promise<void> | undefined;

/** A read still in flight would otherwise land after a change here and undo it. */
async function draftSettled(): Promise<void> {
  const persist = persistApi();
  if (!persist || persist.hasHydrated()) return;
  reading ??= Promise.resolve(persist.rehydrate()).finally(() => {
    reading = undefined;
  });
  await reading;
}

/** Removes the draft from this device (the Sign out action). */
export async function clearWizardDraft(): Promise<void> {
  await draftSettled();
  resetForOwner(null);
  // After the reset: this also drops the debounced write the reset queued.
  const { storage, name } = persistApi()?.getOptions() ?? {};
  if (storage && name) await storage.removeItem(name);
}

const hasContacts = (judges: JudgeDetails) =>
  Object.values(judges).some(judge => judge.email || judge.phone);

const withoutContacts = (judges: JudgeDetails): JudgeDetails =>
  Object.fromEntries(
    Object.entries(judges).map(([id, judge]) => [id, { ...judge, email: '', phone: '' }])
  );

/**
 * For any sign-out, including an expired session or another tab's: judges' email and phone
 * leave the draft, as they leave the saved people (MYK9-2255). The rest stays for its owner.
 */
export async function redactWizardDraftContacts(): Promise<void> {
  await draftSettled();
  const { judgeDetails, parkedCreateDraft } = useWizardStore.getState();
  const parked = parkedCreateDraft?.judgeDetails ?? {};
  if (!hasContacts(judgeDetails) && !hasContacts(parked)) return;
  useWizardStore.setState({
    judgeDetails: withoutContacts(judgeDetails),
    parkedCreateDraft: parkedCreateDraft && {
      ...parkedCreateDraft,
      judgeDetails: withoutContacts(parked),
    },
  });
}
