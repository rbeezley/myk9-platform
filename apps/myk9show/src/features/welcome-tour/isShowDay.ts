import { isTrialDateToday } from '@/features/_shared/trialDateEligibility';
import { getTrialTimezone } from '@/features/registries';
import type { Show } from '@/types/show-types';

/** A trial of this show runs today, on its own clock. With no trial days to go by, say yes. */
export function isShowDay(show: Pick<Show, 'trials'>, now: Date): boolean {
  const trials = (show.trials ?? []).filter(trial => !trial.deletedAt);
  if (trials.length === 0) return true;
  return trials.some(trial =>
    isTrialDateToday(trial.date.slice(0, 10), getTrialTimezone(trial), now)
  );
}
