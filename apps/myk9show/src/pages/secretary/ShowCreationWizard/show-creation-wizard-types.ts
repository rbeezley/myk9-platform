/**
 * Type definitions for the Show Creation Wizard
 */
import type { ShowPasscodes } from '@myk9/core';
import { WIZARD_STEP } from '@/store/wizardSteps';

export { WIZARD_STEP } from '@/store/wizardSteps';

/**
 * A show the wizard just created, used to drive the success overlay before
 * navigating away.
 */
export interface CreatedShow {
  id: string;
  name: string;
  /** The host club, so "Show Created!" can link a payouts line before the store has the show. */
  clubId?: string;
  /**
   * Server-generated plaintext passcodes returned from insert_show_passcodes.
   * Null when the passcode insert failed. `passcodeError` keeps the success
   * overlay visible so the secretary can retry generation without losing the
   * route back to passcode management.
   */
  passcodes: ShowPasscodes | null;
  /** Plain-language failure from the one-time server passcode generation. */
  passcodeError: string | null;
}

export interface WizardStep {
  id: number;
  label: string;
}

/**
 * The wizard's edit modes. `edit-show` was removed: nothing in the app ever
 * linked to it, its labels fell through to "Create Show (Unpublished)", and
 * its save wrote `status` from the button -- so a hand-entered URL could
 * unpublish a live show. Real show editing lives in ShowEditPanel.
 */
export type EditModeType = 'add-trials' | 'add-classes';

export interface EditMode {
  showId: string;
  mode: EditModeType;
}

export interface JudgeDetailsInfo {
  name: string;
  email: string;
  phone: string;
  certifications?: string[] | undefined;
  notes?: string | undefined;
}

export type JudgeDetailsMap = Record<string, JudgeDetailsInfo>;

export type ShowStatus = 'draft' | 'unpublished' | 'published';

/** One-word rail titles (docs/INTENT rail rule); MYK9-3047 split Show Details into three. */
export const WIZARD_STEPS: WizardStep[] = [
  { id: WIZARD_STEP.BASICS, label: 'Basics' },
  { id: WIZARD_STEP.ENTRIES, label: 'Entries' },
  { id: WIZARD_STEP.OFFICIALS, label: 'Officials' },
  { id: WIZARD_STEP.TRIALS, label: 'Trials' },
  { id: WIZARD_STEP.CLASSES, label: 'Classes' },
  { id: WIZARD_STEP.REVIEW, label: 'Review' },
];

/**
 * The wizard steps (indices into WIZARD_STEPS) an edit mode may visit, or null for "all".
 *
 * `add-classes` works on a FIXED set of trials and a show that already exists, so it lives on
 * Classes and Review only. Basics, Entries, Officials and Trials are unreachable: adding or
 * removing trials is the separate `add-trials` mode, and with the trial set fixed the
 * class step's "skip empty-trial checks" rule is correct by construction. Enforced at the
 * store's single step transition, so the indicator, Back, and every in-step link obey it.
 */
const ADD_CLASSES_STEPS: readonly number[] = [WIZARD_STEP.CLASSES, WIZARD_STEP.REVIEW];

export function getAllowedWizardSteps(editMode: EditMode | undefined): readonly number[] | null {
  // A stable reference: callers compare it to the store's copy to decide whether to re-assert.
  return editMode?.mode === 'add-classes' ? ADD_CLASSES_STEPS : null;
}

export function isWizardStepAllowed(
  allowed: readonly number[] | null | undefined,
  step: number
): boolean {
  return allowed == null || allowed.includes(step);
}

/** The step Back goes to from `step`, or null when there is none inside the allowed set. */
export function getPreviousAllowedStep(
  allowed: readonly number[] | null,
  step: number
): number | null {
  for (let candidate = step - 1; candidate >= 0; candidate -= 1) {
    if (isWizardStepAllowed(allowed, candidate)) return candidate;
  }
  return null;
}
