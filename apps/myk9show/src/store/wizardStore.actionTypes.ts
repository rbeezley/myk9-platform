import type { WizardState } from './wizardStore';
import type { CloneHydrationSnapshot } from './wizardStore.cloneTypes';

export interface WizardActions {
  // Navigation
  setCurrentStep: (step: number) => void;
  setAllowedSteps: (steps: readonly number[] | null) => void;
  markStepCompleted: (step: number) => void;
  goToStep: (step: number) => void;

  // Show data
  updateShowData: (data: Partial<WizardState['show']>) => void;
  setSuggestedShowName: (name: string | null) => void;

  // Trial management
  addTrial: (trial: Omit<WizardState['trials'][0], 'id'>) => void;
  updateTrial: (id: string, data: Partial<WizardState['trials'][0]>) => void;
  removeTrial: (id: string) => void;

  // Judge management
  addJudgeToShow: (judgeId: string, details: WizardState['judgeDetails'][string]) => void;
  removeJudgeFromShow: (judgeId: string) => void;
  assignJudgeToClass: (classId: string, judgeId: string) => void;

  // State management
  setDirty: (isDirty: boolean) => void;
  beginCloneHydration: (sourceShowId: string, sourceShowName: string) => number;
  failCloneHydration: (generation: number) => void;
  cancelCloneHydration: (generation: number) => void;
  completeCloneHydration: (generation: number, snapshot: CloneHydrationSnapshot) => void;
  saveProgress: () => void;
  resetWizard: () => void;
  loadDraft: (draft: Partial<WizardState>) => void;
  /** `loadDraft` for Add trials / Add classes: sets the new-show draft aside first. */
  loadEditDraft: (draft: Partial<WizardState>) => void;
  /** Puts the set-aside new-show draft back. A no-op outside an edit visit. */
  endEditVisit: () => void;
}
