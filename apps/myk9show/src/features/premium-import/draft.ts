/** MYK9-3040: put a built import into the wizard draft, and take it out again. */
import { useWizardStore } from '@/store/wizardStore';
import { WIZARD_STEP, pastStart } from '@/store/wizardSteps';
import type { BuiltImport } from './buildImport';
import type { PremiumStep } from './types';

export function applyImport(built: BuiltImport): void {
  const { organization, ...show } = built.show;
  // Through the store action so trials already on screen are retyped with the organization.
  if (organization) useWizardStore.getState().updateShowData({ organization });
  useWizardStore.setState(state => ({
    show: { ...state.show, ...show },
    judgeDetails: { ...state.judgeDetails, ...built.judgeDetails },
    // The premium brings its own trials, so none are added for the show's days.
    ...(built.trials ? { trials: built.trials, seededTrialIds: [] } : {}),
    ...(show.name ? { suggestedShowName: null } : {}),
    premiumImport: built.record,
    // What was filled is reviewed from Basics.
    ...pastStart(),
    isDirty: true,
  }));
}

export function confirmPremiumStep(step: PremiumStep): void {
  useWizardStore.setState(state =>
    state.premiumImport
      ? {
          premiumImport: {
            ...state.premiumImport,
            confirmed: [...new Set([...state.premiumImport.confirmed, step])],
          },
        }
      : state
  );
}

/**
 * Put the draft back as it was before the upload. Offered only while she has not been past
 * Basics, so there is nothing of hers further on to weigh against what the PDF filled.
 */
export function undoImport(): void {
  const { premiumImport: record, judgeDetails } = useWizardStore.getState();
  if (!record) return;
  const added = new Set(record.judges.map(judge => judge.judgeId));
  record.before.show.judgeIds.forEach(id => added.delete(id));
  useWizardStore.setState({
    ...record.before,
    judgeDetails: Object.fromEntries(Object.entries(judgeDetails).filter(([id]) => !added.has(id))),
    premiumImport: null,
    currentStep: WIZARD_STEP.START,
    completedSteps: [],
  });
}
