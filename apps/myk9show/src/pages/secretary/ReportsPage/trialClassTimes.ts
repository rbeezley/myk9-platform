import { getTrialTimezone } from '@/features/registries';
import { formatTime } from '@/lib/format/dates';
import { didNotRun, isEntryAtClosing } from '@/lib/reports/akcReportAccounting';
import type { ReportEntry } from '@/lib/reports/types';
import type { DbClass, DbTrial } from '@/types/database-mappings';

/**
 * MYK9-3835: when the trial itself has no typed start or end time, the class
 * times stand in. The start is the first class started. The end is the last
 * finish, and only once every class with dogs to run has one, so a report
 * pulled mid-day never states a conclusion that has not happened.
 */
export function trialClassTimes(
  trial: DbTrial,
  classes: readonly DbClass[],
  entries: ReadonlyArray<{ classId: string | null; entry: ReportEntry }>
): { classStartTime?: string; classEndTime?: string } {
  const live = classes.filter(cls => cls.status?.toLowerCase() !== 'cancelled' && !cls.deleted_at);
  const withRunners = new Set(
    entries
      .filter(({ entry }) => isEntryAtClosing(entry) && !didNotRun(entry))
      .map(({ classId }) => classId)
  );
  const expected = live.filter(cls => cls.actual_start_time || withRunners.has(cls.id));
  const zone = getTrialTimezone(trial);
  const clock = (instants: Array<string | null>, pick: (...values: number[]) => number) => {
    const times = instants.map(value => Date.parse(value ?? '')).filter(Number.isFinite);
    return times.length ? formatTime(new Date(pick(...times)), zone) : '';
  };

  const start = clock(
    live.map(cls => cls.actual_start_time),
    Math.min
  );
  const finished = expected.length > 0 && expected.every(cls => cls.actual_end_time);
  const end = finished
    ? clock(
        expected.map(cls => cls.actual_end_time),
        Math.max
      )
    : '';
  return { ...(start ? { classStartTime: start } : {}), ...(end ? { classEndTime: end } : {}) };
}
