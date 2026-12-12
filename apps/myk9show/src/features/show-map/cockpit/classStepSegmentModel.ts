import type { ClassChecklistState, ClassChecklistSummary } from './classChecklist';
import { PRINT_BUNDLE_ID, type ClassStep } from './classStepBarModel';

/** Where a step stands for its label: not reached yet, the one to do now, or done. */
export type StepPhase = 'later' | 'current' | 'done';

/** One labelled group on the checklist bar: a step and the checklist items it stands for. */
export interface StepSegmentGroup {
  id: string;
  phase: StepPhase;
  /** The step's words for its phase ("Scoring", "Scoring in progress", "Scoring complete"). */
  label: string;
  /** One state per checklist item, so the bar's segments always add up to "x of 7". */
  states: ClassChecklistState[];
}

const FIXED_WORDS: Readonly<Record<string, Record<StepPhase, string>>> = {
  [PRINT_BUNDLE_ID]: { later: 'Paperwork', current: 'Print paperwork', done: 'Paperwork printed' },
  'class-started': { later: 'Class start', current: 'Start the class', done: 'Class started' },
  'scoring-complete': {
    later: 'Scoring',
    current: 'Scoring in progress',
    done: 'Scoring complete',
  },
};

const PRINT_STEP_IDS: ReadonlySet<string> = new Set(['results-sheet', 'result-labels']);

/**
 * The words a step shows under the bar (MYK9-2968, the owner's state wording table). The results
 * sheet keeps its own label ("Preliminary results" until the judge initials, MYK9-2763), and the
 * judge step keeps the registry's word for initials or signature.
 */
export function stepPhaseLabel(step: Pick<ClassStep, 'id' | 'label'>, phase: StepPhase): string {
  const fixed = FIXED_WORDS[step.id];
  if (fixed) return fixed[phase];
  if (PRINT_STEP_IDS.has(step.id)) {
    if (phase === 'current') return `Print ${step.label.toLowerCase()}`;
    if (phase === 'done') return `${step.label} printed`;
    return step.label;
  }
  return phase === 'done' ? `${step.label} recorded` : step.label;
}

/**
 * The bar's groups, in order. Every checklist item is one segment, so a seven-item checklist is
 * seven segments however the steps are merged; the Print paperwork step spans the items it stands
 * for (check-in sheet and score sheets). Segment colors come from the items, the label from the
 * step: the first step not yet done is current, as on the summary line.
 */
export function buildStepSegmentGroups(
  steps: readonly ClassStep[],
  summary: Pick<ClassChecklistSummary, 'states' | 'total'>
): StepSegmentGroup[] {
  const nextId = steps.find(step => step.state !== 'done')?.id;
  const bundleSpan = summary.total - (steps.length - 1);
  let cursor = 0;
  return steps.map(step => {
    const span = step.id === PRINT_BUNDLE_ID ? Math.max(1, bundleSpan) : 1;
    const states = summary.states.slice(cursor, cursor + span);
    cursor += span;
    const phase: StepPhase =
      step.state === 'done' ? 'done' : step.id === nextId ? 'current' : 'later';
    return { id: step.id, phase, label: stepPhaseLabel(step, phase), states };
  });
}
