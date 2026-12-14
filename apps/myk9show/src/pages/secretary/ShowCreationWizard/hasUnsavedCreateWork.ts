import { hasDraftContent } from './WizardDraftResumeBanner';

/**
 * Whether leaving the Add Show wizard costs the secretary something she typed. The store's
 * dirty flag alone is not enough: the wizard auto-fills a suggested show name and marks itself
 * dirty, and a prompt on a form she has not touched is noise. She has real work once she has
 * moved past the first step, or has put her own name on a show or added a trial.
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
  if (input.completedSteps.length > 0) return true;
  const name = input.showName?.trim() ?? '';
  const untouchedSuggestion = name !== '' && name === input.suggestedShowName?.trim();
  return !untouchedSuggestion || input.trialCount > 0;
}
