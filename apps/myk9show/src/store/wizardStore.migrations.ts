import { format } from 'date-fns';
import { WIZARD_STEP } from './wizardSteps';
import { storeClockTime } from '@myk9/core';
import { withoutJudge, type TrialJudgeFields } from './wizardStore.judges';

const LEGACY_GENERATED_NAME =
  /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) Trial [1-9]\d*$/;

export const WIZARD_STORE_VERSION = 9;

/** Legacy inputs were formatted as local wall-clock ISO, never as UTC instants. */
function recoverSchedule(trial: Record<string, unknown>): Record<string, unknown> {
  if (typeof trial.dateTime !== 'string') return trial;
  const match = trial.dateTime.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/);
  if (!match) return trial;
  const [, year, month, day, hours, minutes, seconds] = match;
  const date = new Date(0);
  date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day) ||
    Number(hours) > 23 ||
    Number(minutes) > 59 ||
    Number(seconds) > 59
  )
    return trial;
  return {
    ...trial,
    ...(!Object.prototype.hasOwnProperty.call(trial, 'trialDate')
      ? { trialDate: `${year}-${month}-${day}` }
      : {}),
    ...(!Object.prototype.hasOwnProperty.call(trial, 'startTimeDraft')
      ? { startTimeDraft: storeClockTime(Number(hours) * 60 + Number(minutes), 'text') }
      : {}),
  };
}

/**
 * v4 (MYK9-2164): online entries are always on, so a saved draft ends with it on whatever it
 * held. Check and cash are left exactly as stored: a draft written under the v3 defaults holds
 * check and cash on, which cannot be told apart from her choosing them, so nothing flips.
 * The v3 rule that turned check and cash on for a blank draft is gone with its defaults.
 */
function withOnlineEntriesOn(state: Record<string, unknown>): Record<string, unknown> {
  if (!state.show || typeof state.show !== 'object') return state;
  const show = state.show as Record<string, unknown>;
  if (show.onlineEntriesEnabled === true) return state;
  return { ...state, show: { ...show, onlineEntriesEnabled: true } };
}

export function migrateWizardState(persistedState: unknown, version: number): unknown {
  if (version >= WIZARD_STORE_VERSION || !persistedState || typeof persistedState !== 'object') {
    return persistedState;
  }
  const state = persistedState as Record<string, unknown>;
  const migrated = withOnlineEntriesOn(
    version < 2 ? migrateTrialNamesAndSchedule(state, version) : state
  );
  const windowed = version < 5 ? withPickedEntryWindow(migrated) : migrated;
  const sixStep = version < 6 ? withSixSteps(windowed) : windowed;
  const limits = version < 7 ? withLimitsStep(sixStep) : sixStep;
  const staffed = withoutRemovedJudges(limits);
  return version < 9 ? withStartStep(staffed) : staffed;
}

/**
 * v9 (MYK9-3040): a Start step sits before Basics. A saved draft nobody has touched opens on
 * it; one with anything entered stays where it was.
 */
function withStartStep(state: Record<string, unknown>): Record<string, unknown> {
  const show = state.show as { name?: unknown } | undefined;
  const untouched =
    show !== undefined &&
    state.currentStep === WIZARD_STEP.BASICS &&
    !(state.completedSteps as unknown[] | undefined)?.length &&
    !show.name &&
    !(state.trials as unknown[] | undefined)?.length;
  return untouched ? { ...state, currentStep: WIZARD_STEP.START } : state;
}

/**
 * v8 (MYK9-3506): removing a judge used to leave them on the classes already given to them,
 * so a saved draft may still hold one. The save would assign that person.
 */
function withoutRemovedJudges(state: Record<string, unknown>): Record<string, unknown> {
  const judgeIds = (state.show as { judgeIds?: unknown } | undefined)?.judgeIds;
  if (!Array.isArray(judgeIds) || !Array.isArray(state.trials)) return state;
  const onShow = new Set(judgeIds);
  const trials = (state.trials as Array<Partial<TrialJudgeFields>>).map(trial => {
    const gone = (trial.classes ?? []).flatMap(item =>
      item.judgeId && !onShow.has(item.judgeId) ? [item.judgeId] : []
    );
    return gone.reduce((next, judgeId) => withoutJudge(next, judgeId), trial as TrialJudgeFields);
  });
  return trials.every((trial, i) => trial === (state.trials as unknown[])[i])
    ? state
    : { ...state, trials };
}

/**
 * v7 (MYK9-3043): the Limits step sits between Classes and Review, so Review moves from step 5
 * to step 6. A draft that was on or past Review reopens on Review; earlier steps keep their index.
 */
function withLimitsStep(state: Record<string, unknown>): Record<string, unknown> {
  const shift = (step: unknown) => (typeof step === 'number' && step >= 5 ? step + 1 : step);
  const currentStep = typeof state.currentStep === 'number' ? shift(state.currentStep) : undefined;
  const completedSteps = Array.isArray(state.completedSteps)
    ? state.completedSteps.map(shift)
    : undefined;
  const sameCompleted =
    completedSteps === undefined ||
    completedSteps.every((step, i) => step === (state.completedSteps as unknown[])[i]);
  if (currentStep === state.currentStep && sameCompleted) return state;
  return {
    ...state,
    ...(currentStep !== undefined ? { currentStep } : {}),
    ...(completedSteps !== undefined ? { completedSteps } : {}),
  };
}

/** Old step index to new: Show Details became Basics, Entries and Officials (MYK9-3047). */
const SIX_STEP_INDEX: Readonly<Record<number, number>> = { 0: 0, 1: 3, 2: 4, 3: 5 };

/**
 * v6 (MYK9-3047): a draft saved on the four-step wizard reopens on the same step. A finished
 * Show Details marks all three steps that replaced it finished, since it held their fields.
 */
function withSixSteps(state: Record<string, unknown>): Record<string, unknown> {
  if (typeof state.currentStep !== 'number' && !Array.isArray(state.completedSteps)) return state;
  const step = typeof state.currentStep === 'number' ? state.currentStep : 0;
  const completed = Array.isArray(state.completedSteps) ? state.completedSteps : [];
  const steps = new Set<number>();
  for (const old of completed) {
    if (typeof old !== 'number') continue;
    if (old === 0) [0, 1, 2].forEach(s => steps.add(s));
    else if (SIX_STEP_INDEX[old] !== undefined) steps.add(SIX_STEP_INDEX[old]!);
  }
  return {
    ...state,
    currentStep: SIX_STEP_INDEX[step] ?? 0,
    completedSteps: [...steps].sort((a, b) => a - b),
  };
}

const PICKED_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * v5 (MYK9-2679): a wizard draft held each end of the entry window as the picker's instant
 * (`toISOString()`), so a 5:00 PM close picked in Los Angeles on Aug 20 reads
 * 2026-08-21T00:00:00.000Z. The picker now keeps the day and the `HH:MM` time apart, read in
 * this device's zone, where they were picked. Only a new-show draft's time was picked: an edit
 * draft held its show's stored day at local midnight, so it keeps the day and no time (the
 * server's whole-day default). A database row's midnight-UTC day is never read here.
 */
function withPickedEntryWindow(state: Record<string, unknown>): Record<string, unknown> {
  if (!state.show || typeof state.show !== 'object') return state;
  const show = { ...(state.show as Record<string, unknown>) };
  const picked = !Array.isArray(state.editBaselineJudgeIds);
  let changed = false;
  for (const [dayField, timeField] of [
    ['entryOpenDate', 'entryOpenTime'],
    ['entryCloseDate', 'entryCloseTime'],
  ] as const) {
    const value = show[dayField];
    if (typeof value !== 'string' || !value.trim() || PICKED_DAY.test(value.trim())) continue;
    const instant = new Date(value);
    if (Number.isNaN(instant.getTime())) continue;
    show[dayField] = format(instant, 'yyyy-MM-dd');
    changed = true;
    if (picked && typeof show[timeField] !== 'string') show[timeField] = format(instant, 'HH:mm');
  }
  return changed ? { ...state, show } : state;
}

/** Convert persisted generated labels to derived defaults and retain custom names as overrides. */
function migrateTrialNamesAndSchedule(
  state: Record<string, unknown>,
  version: number
): Record<string, unknown> {
  if (!Array.isArray(state.trials)) return state;

  return {
    ...state,
    trials: state.trials.map(value => {
      if (!value || typeof value !== 'object') return value;

      const trial = recoverSchedule(value as Record<string, unknown>);
      if (version >= 1) return trial;
      const rest = { ...trial };
      const name = rest.name;
      delete rest.name;
      delete rest.autoGeneratedName;
      const wasGenerated =
        trial.autoGeneratedName === true ||
        (typeof name === 'string' && LEGACY_GENERATED_NAME.test(name));
      const override = wasGenerated
        ? undefined
        : typeof trial.nameOverride === 'string'
          ? trial.nameOverride
          : typeof name === 'string'
            ? name
            : undefined;

      return {
        ...rest,
        ...(override !== undefined ? { nameOverride: override } : {}),
      };
    }),
  };
}
