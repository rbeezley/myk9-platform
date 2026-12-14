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

/** Only wizard-added, unedited trials, one on each of a run of consecutive days: what a seed leaves. */
function isUntouchedSeedSet(trials: WizardTrial[]): boolean {
  const days = trials.map(trial => (trial.autoAdded ? parseWizardDay(trial.trialDate) : undefined));
  return days.every(
    (day, i) => day !== undefined && (i === 0 || differenceInCalendarDays(day, days[i - 1]!) === 1)
  );
}

/**
 * Trial 1 on every show day for a new show (MYK9-3046). It applies when the
 * draft has no trials yet, or when it still holds only the trials a previous
 * seed made and the show days have since changed: those follow the new days.
 * A trial she added or edited (updateTrial clears `autoAdded`), or a removed
 * neighbour, stops it; the existing realignment handles those trials.
 * Undefined when nothing applies.
 */
export function seededTrialsPatch(
  state: Pick<WizardState, 'show' | 'trials' | 'editBaselineJudgeIds'>
): Pick<WizardState, 'trials' | 'trialsMovedCount'> | undefined {
  if (state.editBaselineJudgeIds !== null) return undefined;
  const { show, trials } = state;
  const days = showDays(show.startDate, show.endDate);
  if (days.length === 0) return undefined;
  if (trials.length > 0) {
    if (!isUntouchedSeedSet(trials)) return undefined;
    const current = trials.map(trial => trial.trialDate);
    if (current.length === days.length && current.every((day, i) => day === days[i])) {
      return undefined;
    }
  }
  const trialType = defaultTrialType(show.organization);
  return {
    trials: days.map(trialDate => ({
      id: newWizardTrialId(),
      nameOverride: undefined,
      trialDate,
      eventNumber: '',
      trialType,
      classes: [],
      autoAdded: true,
    })),
    // Nothing she set was moved, so no "we moved" notice.
    trialsMovedCount: 0,
  };
}
