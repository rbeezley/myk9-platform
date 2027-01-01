import { realignTrialsToShowDates } from '@/utils/wizardTrialDates';
import { seededTrialsPatch } from './wizardStore.seedTrials';
import type { WizardState } from './wizardStore';
import { WIZARD_STEP } from './wizardSteps';

/**
 * Draft trials realigned to the current show dates, or undefined when nothing
 * applies: edit modes (they set `editBaselineJudgeIds`) never move existing
 * trials, and with no show start there is nothing to align to. Run once on
 * the forward move off Basics, not per date write: the range picker writes start and end
 * separately, so intermediate ranges are wrong (MYK9-884).
 */
function alignedTrialsPatch(
  state: Pick<WizardState, 'show' | 'trials' | 'editBaselineJudgeIds'>
): Pick<WizardState, 'trials' | 'trialsMovedCount'> | undefined {
  if (state.editBaselineJudgeIds !== null || !state.show.startDate) return undefined;
  const trials = realignTrialsToShowDates(state.trials, state.show.startDate, state.show.endDate);
  if (trials === state.trials) return undefined;
  return {
    trials,
    trialsMovedCount: trials.filter((trial, i) => trial !== state.trials[i]).length,
  };
}

/**
 * The one step transition, shared by setCurrentStep and goToStep (the step
 * header). Only the forward move off Basics realigns trials; Back must not undo
 * a chosen date. Leaving the trial step clears the moved-dates notice.
 */
export function stepTransitionPatch(state: WizardState, step: number): Partial<WizardState> {
  // Start counts too: the rail can jump from it past Basics after dates were changed there.
  const offBasics = state.currentStep <= WIZARD_STEP.BASICS && step > WIZARD_STEP.BASICS;
  // A seed (Trial 1 per show day, MYK9-3046) replaces only trials she never
  // touched, so it moves nothing of hers and does not redirect to the Trials step.
  const seeded = offBasics ? seededTrialsPatch(state) : undefined;
  const aligned = offBasics && !seeded ? alignedTrialsPatch(state) : undefined;
  const leavingTrials = state.currentStep === WIZARD_STEP.TRIALS && step !== WIZARD_STEP.TRIALS;
  // A notice from an earlier move off Basics is still unseen while she is before Trials.
  const unseenMove =
    !!aligned || (state.trialsMovedCount > 0 && state.currentStep < WIZARD_STEP.TRIALS);
  return {
    ...seeded,
    ...aligned,
    ...(!aligned && leavingTrials ? { trialsMovedCount: 0 } : {}),
    // Moved dates are seen, not skipped: a jump past Trials lands on it, from Basics or from
    // Entries and Officials. Next from Basics goes on to Entries as usual; the notice waits
    // for the Trials step (MYK9-3047).
    currentStep: unseenMove && step > WIZARD_STEP.TRIALS ? WIZARD_STEP.TRIALS : step,
  };
}
