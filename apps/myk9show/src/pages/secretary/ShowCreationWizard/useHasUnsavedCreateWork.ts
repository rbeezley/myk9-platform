import { useWizardStore } from '@/store/wizardStore';
import { hasUnsavedCreateWork } from './hasUnsavedCreateWork';

/** Create-mode "typing worth a leave prompt", never in an edit mode or once the show exists. */
export function useHasUnsavedCreateWork(input: { isEditMode: boolean; created: boolean }): boolean {
  const { isDirty, show, trials, completedSteps, suggestedShowName } = useWizardStore();
  if (input.isEditMode || input.created) return false;
  return hasUnsavedCreateWork({
    storeIsDirty: isDirty,
    showName: show.name,
    suggestedShowName,
    trialCount: trials.length,
    completedSteps,
  });
}
