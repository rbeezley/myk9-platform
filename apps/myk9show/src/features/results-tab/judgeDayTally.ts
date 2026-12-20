import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';

import type { ResultsClassRow } from './buildResultsClassRows';
import type { JudgeSignOffGroup } from './judgeSignOffGroup';

export interface JudgeDayTally {
  total: number;
  /** Initialled (or signed): nothing left. */
  done: number;
  /** The day's judging is over and the initials are owed now. */
  due: number;
  /** Still being judged: the initials come later. */
  inProgress: number;
}

function unjudgedSigned(group: JudgeSignOffGroup): boolean {
  return group.classes.every(item => item.signedOffAt !== null);
}

/**
 * Judge-days by where they stand (MYK9-3249), from the existing judge-day logic: a record is done
 * once initialled and due once every class of the day has finished; a class with no judge set is
 * due once its day is complete. Everything else is still in progress, never overdue.
 */
export function tallyJudgeDays(
  records: readonly JudgeRecord[],
  unjudged: readonly JudgeSignOffGroup[]
): JudgeDayTally {
  const total = records.length + unjudged.length;
  const done =
    records.filter(record => record.ready).length + unjudged.filter(unjudgedSigned).length;
  const due =
    records.filter(record => !record.ready && record.review.done).length +
    unjudged.filter(group => !unjudgedSigned(group) && group.dayComplete).length;
  return { total, done, due, inProgress: total - done - due };
}

/**
 * Whether a judge's day has a finished class or a scored dog to print. The judge review packet lists every class of
 * the day; with no dog scored yet it would print empty result lines, so the row says when results
 * become available instead of offering that print (MYK9-3249).
 */
export function hasAnyScore(
  record: JudgeRecord,
  rowsById: ReadonlyMap<string, ResultsClassRow>
): boolean {
  if (record.review.finishedCount > 0) return true;
  return record.review.classes.some(item => (rowsById.get(item.classId)?.scoredCount ?? 0) > 0);
}
