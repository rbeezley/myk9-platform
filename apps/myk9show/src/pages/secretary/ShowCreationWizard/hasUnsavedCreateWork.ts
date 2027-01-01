import { hasWorkPastStart } from '@/store/wizardSteps';
import { hasDraftContent } from './WizardDraftResumeBanner';

/**
 * Whether leaving the Add Show wizard costs the secretary something she typed. The store's
 * dirty flag alone is not enough: the wizard auto-fills a suggested show name and marks itself
 * dirty, and a prompt on a form she has not touched is noise. She has real work once she has
 * moved past the first step, or has put her own name on a show or added a trial. Known limit:
 * edits to other first-step fields while the name is still the untouched suggestion do not
 * prompt; the draft is kept on the device either way.
 */
export function hasUnsavedCreateWork(input: {
  storeIsDirty: boolean;
  showName: string | undefined;
  suggestedShowName: string | null;
  trialCount: number;
  completedSteps: readonly number[];
}): boolean {
  if (!input.storeIsDirty) return false;
  if (!hasDraftContent({ showName: input.showName, trialCount: input.trialCount })) return false;
  // Leaving Start is a choice of how to begin, not work of its own.
  if (hasWorkPastStart(input.completedSteps)) return true;
  const name = input.showName?.trim() ?? '';
  const untouchedSuggestion = name !== '' && name === input.suggestedShowName?.trim();
  return !untouchedSuggestion || input.trialCount > 0;
}
