import {
  AREA_TIME_CLEAR_FIELDS,
  SCORE_DETAIL_CLEAR_FIELDS,
} from '@/services/replication/scoreResetFields';
import { formatDuration } from '@myk9/core';
import type { PaperResult } from './paper-scoring-types';
import { ScoreRefusedError } from './scoreStamp';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

interface PaperSave {
  result: PaperResult;
  /** The sheet's one time field. */
  totalSeconds: number;
  /** `(num_areas ?? 1) <= 1`, as the server reads it. */
  isOneArea: boolean;
  /** Areas 1 to 3 as the server limits them. */
  areaLimits?: number[] | undefined;
}

/**
 * Every detail and area-time column a paper save writes, decided here alone (MYK9-3789).
 * The sheet records none of them. A correction of a scored run that leaves the total as it
 * was writes none, so the stored breakdown stays whole, also for areas the class has since
 * dropped. A new total no longer matches the area times, so they go. A run that was not
 * scored starts clean, and so does one corrected to Absent: that dog did not run.
 */
export function paperSaveDetail(
  current: ReplicatedEntry,
  { result, totalSeconds, isOneArea, areaLimits = [] }: PaperSave
): Partial<ReplicatedEntry> {
  // MYK9-2111: a one-area class has one time, so area 1 is the total. The server rewrites
  // a blank area 1 itself; sending it keeps a replayed save equal to the stored row.
  const area1 = isOneArea ? { area1_time_seconds: totalSeconds } : {};
  if (result === 'ABS' || !(current.is_scored ?? current.isScored)) {
    return { ...SCORE_DETAIL_CLEAR_FIELDS, ...area1 };
  }
  const stored = Number(current.search_time_seconds ?? current.searchTimeSeconds ?? 0);
  if (Math.round(stored * 100) !== Math.round(totalSeconds * 100)) {
    return { ...AREA_TIME_CLEAR_FIELDS, ...area1 };
  }
  if (result === 'Q') refuseKeptAreaOverLimit(current, areaLimits);
  return {};
}

/**
 * The server checks each kept area time when a run becomes Qualified
 * (private.entries_refuse_invalid_qualified), so refuse here rather than queue a score it
 * will reject. A run already Qualified with this total is not checked again.
 */
function refuseKeptAreaOverLimit(current: ReplicatedEntry, areaLimits: number[]): void {
  if ((current.result_status || current.resultStatus) === 'qualified') return;
  const times = [
    current.area1_time_seconds,
    current.area2_time_seconds,
    current.area3_time_seconds,
  ];
  times.forEach((time, index) => {
    const seconds = Number(time ?? 0);
    const limit = areaLimits[index] ?? 0;
    if (limit <= 0 || seconds <= limit) return;
    throw new ScoreRefusedError(
      `Area ${index + 1} time ${formatDuration(seconds, 'search')} is over the ` +
        `${formatDuration(limit, 'search')} limit. Keep it NQ, or press Clear result and ` +
        'enter the run again.'
    );
  });
}
