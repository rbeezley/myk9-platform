import { setJudgeDayCapacity } from '@/services/database/judges/judgeDayCapacity';
import {
  collectJudgeDays,
  judgeDayKey,
  liveJudgeDayLimits,
} from '@/components/shows/wizard/steps/wizardLimits';
import { format, parseISO } from 'date-fns';
import { logger } from '@/services/LoggingService';
import { useWizardStore, type WizardState } from '@/store/wizardStore';

/**
 * Save the Limits step's judge-day entry limits after a NEW show saved (MYK9-3043). The limit
 * lives on the judge's assignment rows (`judge_assignments.day_capacity_override`), which exist
 * only once the show does, so it is written through the same RPC Show Desk uses. Each limit is
 * tried on its own; the ones that failed are returned so the caller can say which to set later.
 */
export async function saveWizardJudgeDayLimits({
  showId,
  trials,
  judgeDayLimits,
}: {
  showId: string;
  trials: WizardState['trials'];
  judgeDayLimits: WizardState['judgeDayLimits'];
}): Promise<{ attempted: number; failed: number; failures: JudgeDayLimit[] }> {
  const limits = liveJudgeDayLimits(judgeDayLimits ?? {}, trials);
  const days = collectJudgeDays(trials).filter(day => limits[judgeDayKey(day.judgeId, day.date)]);
  const failures: JudgeDayLimit[] = [];
  const capacityFor = (day: { judgeId: string; date: string }) =>
    limits[judgeDayKey(day.judgeId, day.date)]!;
  for (const day of days) {
    try {
      await setJudgeDayCapacity(showId, day.judgeId, day.date, capacityFor(day));
    } catch (error) {
      failures.push({ ...day, capacity: capacityFor(day) });
      logger.warn('Failed to save a judge-day entry limit', 'wizard', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { attempted: days.length, failed: failures.length, failures };
}

interface JudgeDayLimit {
  judgeId: string;
  date: string;
  capacity: number;
}

/** "Name Fri Feb 20: 60", one per limit, so the secretary knows exactly what to set later. */
const describeLimits = (limits: readonly JudgeDayLimit[]) => {
  const names = useWizardStore.getState().judgeDetails;
  return limits
    .map(
      limit =>
        `${names[limit.judgeId]?.name || 'Judge'} ${format(parseISO(limit.date), 'EEE MMM d')}: ${limit.capacity}`
    )
    .join('; ');
};

export const judgeDayLimitsWarning = (
  failed: number,
  attempted: number,
  failures: readonly JudgeDayLimit[] = []
) => {
  const which = failures.length > 0 ? ` Set these in Show Desk: ${describeLimits(failures)}.` : '';
  return failed === attempted
    ? `The show was saved, but its judge entry limits could not be saved.${which || ' Open Show Desk to set them.'}`
    : `The show was saved, but ${failed} of ${attempted} judge entry limits could not be saved.${which || ' Open Show Desk to set them.'}`;
};

type Warn = { warning: (message: string) => void };

/** Saves the draft's judge-day limits for a just-created show and warns for any that failed. */
export async function saveAndReportJudgeDayLimits(
  showId: string,
  trials: WizardState['trials'],
  notifications: Warn
): Promise<void> {
  // An edit draft (Add trials / Add classes) never writes judge-day limits: a parked new-show
  // draft can still hold some, and they must not land on an existing show.
  if (useWizardStore.getState().editBaselineJudgeIds !== null) return;
  const { attempted, failed, failures } = await saveWizardJudgeDayLimits({
    showId,
    trials,
    judgeDayLimits: useWizardStore.getState().judgeDayLimits,
  });
  if (failed > 0) notifications.warning(judgeDayLimitsWarning(failed, attempted, failures));
}

/**
 * Offline, the judges' assignment rows are not on the server yet, so a judge-day limit cannot be
 * written: say so rather than lose it silently.
 */
export function warnJudgeDayLimitsNeedConnection(
  trials: WizardState['trials'],
  notifications: Warn
): void {
  const state = useWizardStore.getState();
  // An edit draft (Add trials / Add classes) never writes judge-day limits.
  if (state.editBaselineJudgeIds !== null) return;
  const limits = liveJudgeDayLimits(state.judgeDayLimits ?? {}, trials);
  const pending = collectJudgeDays(trials)
    .filter(day => limits[judgeDayKey(day.judgeId, day.date)])
    .map(day => ({ ...day, capacity: limits[judgeDayKey(day.judgeId, day.date)]! }));
  if (pending.length === 0) return;
  notifications.warning(
    `The show was saved, but judge entry limits need a connection. Set these in Show Desk: ${describeLimits(pending)}.`
  );
}
