import type { ClassChecklistState, ClassChecklistSummary } from './classChecklist';
import { judgeSignOffWording } from '../judgeSignOff';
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
 * judge step keeps the registry's own words for initials or signature.
 */
export function stepPhaseLabel(
  step: Pick<ClassStep, 'id' | 'label' | 'detail'>,
  phase: StepPhase
): string {
  const fixed = FIXED_WORDS[step.id];
  if (fixed) return fixed[phase];
  if (PRINT_STEP_IDS.has(step.id)) {
    if (phase === 'current') return `Print ${step.label.toLowerCase()}`;
    if (phase === 'done') return `${step.label} printed`;
    return step.label;
  }
  if (step.id === 'judge-signature') return judgeStepLabel(step, phase);
  return step.label;
}

/** Every registry's "nothing needed signing" line (every entry pulled or scratched). */
const NO_SIGN_OFF_DETAILS: ReadonlySet<string> = new Set(
  [judgeSignOffWording('AKC'), judgeSignOffWording('UKC')].map(w => w.checklistNoneDetail)
);

/**
 * The registry's own words ("Judge's initials collected", "Judge signature collected"): the
 * thing before it is done, the full label once it is, and the no-sign-off line when every entry
 * was pulled or scratched, so nothing needed signing.
 */
function judgeStepLabel(step: Pick<ClassStep, 'label' | 'detail'>, phase: StepPhase): string {
  if (phase !== 'done') return step.label.replace(/ collected$/, '');
  if (step.detail && NO_SIGN_OFF_DETAILS.has(step.detail)) return step.detail;
  return step.label;
}

/** The two sheets the Print paperwork step stands for, each under its own segment. */
const BUNDLE_SHEET_LABELS: readonly string[] = ['Check-in sheet', 'Score sheets'];

/**
 * The bar's groups, in order. Every checklist item is one segment with its own label under it
 * (MYK9-3081), so a seven-item checklist shows seven segments and seven labels. The Print paperwork
 * step stands for two items (check-in sheet and score sheets) and shows one group for each: the
 * step's own words still name its button and the summary line. Segment colors come from the items;
 * the first step not yet done is current, as on the summary line.
 */
export function buildStepSegmentGroups(
  steps: readonly ClassStep[],
  summary: Pick<ClassChecklistSummary, 'states' | 'total'>
): StepSegmentGroup[] {
  const nextId = steps.find(step => step.state !== 'done')?.id;
  const bundleSpan = summary.total - (steps.length - 1);
  let cursor = 0;
  return steps.flatMap(step => {
    const span = step.id === PRINT_BUNDLE_ID ? Math.max(1, bundleSpan) : 1;
    const states = summary.states.slice(cursor, cursor + span);
    cursor += span;
    const phase: StepPhase =
      step.state === 'done' ? 'done' : step.id === nextId ? 'current' : 'later';
    if (step.id !== PRINT_BUNDLE_ID) {
      return [{ id: step.id, phase, label: stepPhaseLabel(step, phase), states }];
    }
    return states.map((state, index) => ({
      id: `${step.id}-${index}`,
      phase: (state === 'done' ? 'done' : phase === 'done' ? 'later' : phase) as StepPhase,
      label: BUNDLE_SHEET_LABELS[index] ?? step.label,
      states: [state],
    }));
  });
}
