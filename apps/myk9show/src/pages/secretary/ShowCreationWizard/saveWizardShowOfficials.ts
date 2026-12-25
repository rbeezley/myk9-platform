/**
 * Writes the wizard's officials after the show is saved.
 *
 * A new show only grants (`grantShowOfficials`). An existing show (Add Trials, Add Classes) may
 * already have a Chair and a Secretary, so a changed pick REPLACES the holder, with the same
 * save the Edit Show Personnel tab uses (MYK9-3571). Only changed picks are written: re-granting
 * an unchanged one would bring back an official someone else had since replaced.
 */
import { savePersonnel } from '@/components/panels/edit/savePersonnel';
import type { PersonnelDraft } from '@/components/panels/edit/personnelDraft';
import { notifications } from '@/lib/notifications';
import { useUserStore } from '@/store/userStore';
import type { WizardState } from '@/store/wizardStore';
import { grantShowOfficials, officialsDeferredOfflineMessage } from './grantShowOfficials';

interface WizardOfficials {
  secretary: string[];
  chairman: string[];
  steward: string[];
}

/** Null when the show's officials could not be read: every pick is then one she made. */
type OfficialsBaseline = WizardState['editBaselineOfficials'];

function changedPicks(
  officials: WizardOfficials,
  baseline: OfficialsBaseline
): PersonnelDraft['picks'] {
  const { people } = useUserStore.getState();
  const picks: PersonnelDraft['picks'] = {};
  for (const role of ['chairman', 'secretary'] as const) {
    const ids = officials[role] ?? [];
    const personId = ids[0];
    if (!personId || ids.join() === baseline?.[role].join()) continue;
    const person = people.find(p => p.id === personId);
    const name = person ? `${person.firstName} ${person.lastName}`.trim() : 'The new person';
    picks[role] = { personId, name };
  }
  return picks;
}

/**
 * Returns false when an existing show's officials did not all save (already reported here).
 * A new show throws `OfficialsNotAssignedError` instead.
 */
export async function saveWizardShowOfficials({
  showId,
  isEdit,
  officials,
  isOnline,
  baseline,
}: {
  showId: string;
  isEdit: boolean;
  /** Captured when the save began: a draft rebuild during the save resets the store's copy. */
  baseline: OfficialsBaseline;
  officials: WizardOfficials;
  isOnline: boolean;
}): Promise<boolean> {
  if (!isEdit) {
    const { deferredOffline } = await grantShowOfficials({ showId, officials, isOnline });
    if (deferredOffline > 0) {
      notifications.warning(officialsDeferredOfflineMessage(deferredOffline));
    }
    return true;
  }

  const picks = changedPicks(officials, baseline);
  const changed = Object.keys(picks).length;
  if (changed === 0) return true;
  if (!isOnline) {
    notifications.warning(officialsDeferredOfflineMessage(changed));
    return true;
  }

  // The server refuses a Chair who is still Secretary, and the shared save writes Chair first.
  // So when the old Secretary becomes Chair, their replacement is saved before them.
  const { chairman, secretary } = picks;
  const batches: PersonnelDraft['picks'][] =
    chairman && secretary && baseline?.secretary.includes(chairman.personId)
      ? [{ secretary }, { chairman }]
      : [picks];
  const messages: string[] = [];
  for (const batch of batches) {
    const { errors } = await savePersonnel(showId, {
      picks: batch,
      addresses: {},
      addressHolders: {},
      committee: null,
    });
    messages.push(...Object.values(errors));
  }
  if (messages.length === 0) return true;
  notifications.warning(
    `The show was saved, but check its officials under Edit Show, Personnel. ${messages.join(' ')}`
  );
  return false;
}
