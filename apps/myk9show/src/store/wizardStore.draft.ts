import { resolvePremiumStyle } from '@/types/premium-types';
import type { WizardState } from './wizardStore';

/** The part of the wizard that is written to this device: the resumable draft. */
export type PersistedWizardDraft = Pick<
  WizardState,
  | 'ownerId'
  | 'currentStep'
  | 'completedSteps'
  | 'lastSaved'
  | 'show'
  | 'trials'
  | 'judgeAssignments'
  | 'judgeDayLimits'
  | 'entryAcceptance'
  | 'judgeDetails'
  | 'editBaselineJudgeIds'
  | 'editBaselineEntryWindow'
  | 'seededTrialIds'
  | 'cloneSourceShowId'
>;

/**
 * Judges' email and phone are never written to this device (MYK9-3511): the new-show save does
 * not send them, so a resumed draft has no use for them, and nothing has to remove them later.
 */
function withoutContacts(judges: WizardState['judgeDetails']): WizardState['judgeDetails'] {
  return Object.fromEntries(
    Object.entries(judges).map(([id, judge]) => [id, { ...judge, email: '', phone: '' }])
  );
}

export function pickPersistedDraft(state: WizardState): PersistedWizardDraft {
  return {
    ownerId: state.ownerId ?? null,
    currentStep: state.currentStep,
    completedSteps: state.completedSteps,
    lastSaved: state.lastSaved,
    show: state.show,
    trials: state.trials,
    judgeAssignments: state.judgeAssignments,
    judgeDayLimits: state.judgeDayLimits,
    entryAcceptance: state.entryAcceptance,
    judgeDetails: withoutContacts(state.judgeDetails),
    // Kept with the draft it describes: a draft restored without it could only
    // add judges, never remove them.
    editBaselineJudgeIds: state.editBaselineJudgeIds,
    editBaselineEntryWindow: state.editBaselineEntryWindow,
    seededTrialIds: state.seededTrialIds,
    // Kept with the draft so a cloned draft resumed after a reload still copies its source's
    // club waivers (MYK9-3064).
    cloneSourceShowId: state.cloneSourceShowId ?? null,
  };
}

/**
 * What goes to disk. Add trials / Add classes rebuild their draft from the show on every
 * visit, so they have nothing worth resuming; while one is open the disk keeps the new-show
 * draft that was set aside for it (MYK9-1794). Writing the edit draft instead is how opening
 * Add classes on one show used to destroy a half-built new show, and how backing out of it
 * left an existing show where Add Show would offer to resume it.
 */
export function draftToPersist(state: WizardState): PersistedWizardDraft {
  return state.parkedCreateDraft ?? pickPersistedDraft(state);
}

/**
 * Backfill canonical defaults onto persisted/loaded show state. Handles
 * `officials` (each role array missing or non-array → `[]`) and `style`
 * (missing → DEFAULT_PREMIUM_STYLE) so older drafts and manually-edited
 * storage still produce a well-formed wizard state.
 */
export function ensureShowDefaults<T extends { show: WizardState['show'] }>(state: T): T {
  const o = state.show.officials as Partial<WizardState['show']['officials']> | undefined;
  const secretary = Array.isArray(o?.secretary) ? o!.secretary : [];
  const chairman = Array.isArray(o?.chairman) ? o!.chairman : [];
  const steward = Array.isArray(o?.steward) ? o!.steward : [];
  const style = resolvePremiumStyle(state.show.style);
  if (
    o &&
    o.secretary === secretary &&
    o.chairman === chairman &&
    o.steward === steward &&
    state.show.style === style
  ) {
    return state;
  }
  return {
    ...state,
    show: {
      ...state.show,
      officials: { secretary, chairman, steward },
      style,
    },
  };
}

/** The state patch that sets or (undefined) clears one judge-day limit (MYK9-3043). */
export function judgeDayLimitPatch(
  limits: Record<string, number> | undefined,
  judgeId: string,
  date: string,
  limit: number | undefined
): Pick<WizardState, 'judgeDayLimits' | 'isDirty'> {
  const next = { ...limits };
  if (limit === undefined) delete next[`${judgeId}|${date}`];
  else next[`${judgeId}|${date}`] = limit;
  return { judgeDayLimits: next, isDirty: true };
}
