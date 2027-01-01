/**
 * The create-show wizard's steps, by index (MYK9-3047). Every step reference
 * goes through these names, never a bare number: the step list changed from
 * four to six once, and a literal index silently pointed at the wrong step.
 */
export const WIZARD_STEP = {
  BASICS: 0,
  ENTRIES: 1,
  OFFICIALS: 2,
  TRIALS: 3,
  CLASSES: 4,
  LIMITS: 5,
  REVIEW: 6,
} as const;

export type WizardStepIndex = (typeof WIZARD_STEP)[keyof typeof WIZARD_STEP];
