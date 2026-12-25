import { getTrialTimezone, lastTrialDay } from '@/features/registries';
import { formatDeadlineDay } from '@/features/registries/closeoutDuties';
import { todayInTimeZone } from '@/features/payments/entryCloseDeadline';
import { isCancelledStatus } from '@/features/show-closeout/closeoutStatus';
import type { SyncableTrial } from '@/store/trial-store-types';

import type { ResultsClassRow } from './buildResultsClassRows';

/** Where the show stands, for how Finish words itself (MYK9-3591). */
export interface FinishStage {
  closed: boolean;
  /** Not closed and not published, so the close step will refuse. */
  unpublished: boolean;
  /** The show's status is not read, so closing is never the recommended step. */
  statusUnknown: boolean;
  /** No dog has a score yet, and the show's days are not over. */
  before: boolean;
  /** The last show day is still to come: a dog without a result is expected. */
  judgingAhead: boolean;
  /** "Mon, Feb 8" while the first show day is still to come. */
  startsOn: string | null;
}

export function readFinishStage({
  closed,
  unpublished = false,
  statusUnknown = false,
  rows,
  trials,
  entriesReadable,
  now,
}: {
  closed: boolean;
  unpublished?: boolean | undefined;
  statusUnknown?: boolean | undefined;
  rows: readonly ResultsClassRow[];
  trials: readonly SyncableTrial[];
  entriesReadable: boolean;
  now: Date;
}): FinishStage {
  const days = trials
    .filter(trial => !isCancelledStatus(trial.status))
    .map(trial => lastTrialDay([{ date: trial.trialDate, timeZone: getTrialTimezone(trial) }]))
    .filter((day): day is string => day !== null)
    .sort();
  const first = days[0];
  const last = days[days.length - 1];
  const today = todayInTimeZone(now, getTrialTimezone(trials[0]));
  const known = Boolean(first && last && today);
  // An unread score count is never "no dog scored".
  // Nor is a day with a sign-off already owed or recorded (every dog absent).
  const noScores =
    entriesReadable &&
    rows.every(row => row.scoredCount === 0 && !['needs-initials', 'done'].includes(row.phase));
  return {
    closed,
    unpublished: !closed && unpublished,
    statusUnknown,
    before: !closed && known && noScores && today! <= last!,
    judgingAhead: !closed && known && today! < last!,
    startsOn: !closed && known && today! < first! ? formatDeadlineDay(first!) : null,
  };
}
