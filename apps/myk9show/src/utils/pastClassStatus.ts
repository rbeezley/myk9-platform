import { getStatusDescriptor } from '@/components/status';
import { isTrialDayPast } from '@/pages/MyEntriesPage/modules/dayCheckIn';
import { parseLocalDateString } from '@/utils/dateLocal';

/** The same words My Entries uses for a past-day entry with no result. */
export const PAST_CLASS_LABEL = 'Awaiting results';

interface PastClassInput {
  status: string | null | undefined;
  trialDate?: string | null | undefined;
  trialTimezone?: string | undefined;
}

/**
 * MYK9-3464: what an exhibitor or visitor reads for a class still marked not
 * started after its trial day (in the trial's zone). Nobody updated it, so the
 * app cannot say it ran, finished or was skipped. `undefined` keeps the stored
 * status's own label. Secretary and ringside screens do not use this.
 */
export function pastClassStatusLabel(
  { status, trialDate, trialTimezone }: PastClassInput,
  now = new Date()
): string | undefined {
  if (!trialDate) return undefined;
  if (getStatusDescriptor('class', status).shape !== 'not-started') return undefined;
  return isTrialDayPast(parseLocalDateString(trialDate), trialTimezone, now)
    ? PAST_CLASS_LABEL
    : undefined;
}
