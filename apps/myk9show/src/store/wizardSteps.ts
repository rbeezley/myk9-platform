/**
 * The create-show wizard's steps, by index (MYK9-3047). Every step reference
 * goes through these names, never a bare number: the step list changed from
 * four to six once, and a literal index silently pointed at the wrong step.
 */
export const WIZARD_STEP = {
  // "How do you want to start?" (MYK9-3040), new shows only. It sits at -1 so every later step
  // keeps the index that saved drafts already hold.
  START: -1,
  BASICS: 0,
  ENTRIES: 1,
  OFFICIALS: 2,
  TRIALS: 3,
  CLASSES: 4,
  LIMITS: 5,
  REVIEW: 6,
} as const;

export type WizardStepIndex = (typeof WIZARD_STEP)[keyof typeof WIZARD_STEP];

/** Has the secretary finished any step after Start? */
export const hasWorkPastStart = (completedSteps: readonly number[]) =>
  completedSteps.some(step => step !== WIZARD_STEP.START);

/** Where filling the form in one go (clone, premium upload) lands: Basics, with Start done. */
export const pastStart = () => ({
  currentStep: WIZARD_STEP.BASICS,
  completedSteps: [WIZARD_STEP.START as number],
});
