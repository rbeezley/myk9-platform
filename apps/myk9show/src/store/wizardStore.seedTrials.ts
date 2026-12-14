import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { parseWizardDay } from '@/utils/wizardTrialDates';
import { defaultTrialType } from './wizardStore.trialType';
import type { WizardState } from './wizardStore';

type WizardTrial = WizardState['trials'][number];

/**
 * Longest show the wizard seeds one trial per day for. Shows run one to four
 * days; a longer range is more likely a mistyped end date than a show, and a
 * week of cards she must delete is worse than one Add First Trial press.
 */
export const MAX_SEEDED_SHOW_DAYS = 7;

/** The temp id every wizard draft trial carries (shared with addTrial). */
export function newWizardTrialId(): string {
  return `trial-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Every day of the show, `yyyy-MM-dd`, or [] when the dates are unusable or too long. */
export function showDays(startDate: string, endDate: string): string[] {
  const start = parseWizardDay(startDate);
  if (!start) return [];
  const end = parseWizardDay(endDate) ?? start;
  const count = differenceInCalendarDays(end, start) + 1;
  if (count < 1 || count > MAX_SEEDED_SHOW_DAYS) return [];
  return Array.from({ length: count }, (_, i) => format(addDays(start, i), 'yyyy-MM-dd'));
}

/**
 * The draft still holds exactly the trials the last seed made, none edited:
 * same ids (nothing removed or added) and every one still marked `autoAdded`.
 */
function isUntouchedSeedSet(trials: WizardTrial[], seededIds: string[]): boolean {
  return (
    trials.length === seededIds.length &&
    trials.every((trial, i) => trial.autoAdded && trial.id === seededIds[i])
  );
}

/**
 * Trial 1 on every show day for a new show (MYK9-3046). The first seed runs
 * once per draft, when it has no trials and was never seeded or cloned
 * (`seededTrialIds` null; a clone sets []). Later it re-seeds only while the
 * draft holds exactly the seeded trials, unedited, and the show days or the
 * registry's default trial type changed. A trial she edited (updateTrial
 * clears `autoAdded`), added or removed stops it for good; the existing date
 * realignment handles those trials. Undefined when nothing applies.
 */
export function seededTrialsPatch(
  state: Pick<WizardState, 'show' | 'trials' | 'editBaselineJudgeIds' | 'seededTrialIds'>
): Pick<WizardState, 'trials' | 'trialsMovedCount' | 'seededTrialIds'> | undefined {
  if (state.editBaselineJudgeIds !== null) return undefined;
  const { show, trials } = state;
  const seededIds = state.seededTrialIds ?? null;
  const days = showDays(show.startDate, show.endDate);
  if (days.length === 0) return undefined;
  const trialType = defaultTrialType(show.organization);
  if (seededIds === null) {
    if (trials.length > 0) return undefined;
  } else {
    if (seededIds.length === 0 || !isUntouchedSeedSet(trials, seededIds)) return undefined;
    const unchanged =
      trials.length === days.length &&
      trials.every((trial, i) => trial.trialDate === days[i] && trial.trialType === trialType);
    if (unchanged) return undefined;
  }
  const seeded = days.map(trialDate => ({
    id: newWizardTrialId(),
    nameOverride: undefined,
    trialDate,
    eventNumber: '',
    trialType,
    classes: [],
    autoAdded: true as const,
  }));
  // Nothing she set was moved, so no "we moved" notice.
  return { trials: seeded, trialsMovedCount: 0, seededTrialIds: seeded.map(trial => trial.id) };
}
