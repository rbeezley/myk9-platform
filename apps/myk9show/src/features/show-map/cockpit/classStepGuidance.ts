import type { CockpitLifecycle } from './secretaryCockpitTypes';
import { PRINT_BUNDLE_ID, type ClassStep } from './classStepBarModel';

/**
 * What each class checklist step does, whether it can be skipped, and how far it reaches
 * (MYK9-2964). Wording approved by the owner on the decision card for the mockup. The steps and
 * their done-state come from `buildClassChecklist`; this only explains them.
 */
export interface ClassStepGuidance {
  /** One plain-words line: what the step accomplishes. Shown on steps not yet done. */
  description: string;
  /** What the step is required for; absent for an optional step. */
  requiredFor?: string;
  /** Whether the step reaches this class or more than it. */
  scope: string;
}

const THIS_CLASS = 'This class';

const PAPERWORK: ClassStepGuidance = {
  description: 'Armband labels, check-in sheet and score sheets for this class.',
  requiredFor: 'show day',
  scope: THIS_CLASS,
};

const GUIDANCE: Readonly<Record<string, ClassStepGuidance>> = {
  [PRINT_BUNDLE_ID]: PAPERWORK,
  'check-in-sheet': { ...PAPERWORK, description: 'The sheet exhibitors check in against.' },
  scoresheet: { ...PAPERWORK, description: 'The sheets the judge scores on in the ring.' },
  'class-started': {
    description: "Records when the class really began, for the show's timing.",
    scope: THIS_CLASS,
  },
  'scoring-complete': {
    description: 'Every dog scored, on a phone, tablet or paper.',
    requiredFor: 'results',
    scope: THIS_CLASS,
  },
  'results-sheet': {
    description: 'The sheet to post once scoring is done.',
    requiredFor: 'posting results',
    scope: THIS_CLASS,
  },
  'result-labels': {
    description: 'Labels for ribbons or exhibitor packets.',
    scope: THIS_CLASS,
  },
  'judge-signature': {
    description: "The judge signs off the day's results for the registry.",
    requiredFor: 'closing out',
    scope: "Whole judge's day",
  },
};

export function classStepGuidance(stepId: string): ClassStepGuidance | undefined {
  return GUIDANCE[stepId];
}

/** "Required for results · This class", or "Optional · This class". */
export function classStepTag(guidance: ClassStepGuidance): string {
  const need = guidance.requiredFor ? `Required for ${guidance.requiredFor}` : 'Optional';
  return `${need} · ${guidance.scope}`;
}

/** What the class itself says about progress; unknown (null/undefined) never counts as untouched. */
export interface ClassProgress {
  lifecycle?: CockpitLifecycle | null | undefined;
  scoredCount?: number | null | undefined;
}

export type ClassMilestone = 'ready-for-show-day' | 'finished';

const READY_STEP_IDS = [PRINT_BUNDLE_ID, 'check-in-sheet', 'scoresheet'] as const;

/**
 * The line that says the secretary can stop: paperwork printed before the class begins is
 * "ready for show day"; every required step done is "finished". Null while required work remains.
 */
export function classMilestone(
  steps: readonly ClassStep[],
  progress: ClassProgress
): ClassMilestone | null {
  if (steps.length === 0) return null;
  const required = steps.filter(step => GUIDANCE[step.id]?.requiredFor);
  if (required.length > 0 && required.every(step => step.state === 'done')) return 'finished';
  const byId = new Map(steps.map(step => [step.id, step]));
  const paperwork = READY_STEP_IDS.map(id => byId.get(id)).filter(
    (step): step is ClassStep => step !== undefined
  );
  // Positive evidence only: a lagging sync can leave a class "not started" with dogs scored.
  const untouched = progress.lifecycle === 'not-started' && progress.scoredCount === 0;
  return paperwork.length > 0 && paperwork.every(step => step.state === 'done') && untouched
    ? 'ready-for-show-day'
    : null;
}

export const CLASS_MILESTONE_TEXT: Record<ClassMilestone, string> = {
  'ready-for-show-day': "You're ready for show day.",
  finished: 'This class is finished.',
};
