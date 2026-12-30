import {
  AREA_TIME_CLEAR_FIELDS,
  SCORE_DETAIL_CLEAR_FIELDS,
} from '@/services/replication/scoreResetFields';
import { formatDuration } from '@myk9/core';
import type { PaperResult } from './paper-scoring-types';
import { ScoreRefusedError } from './scoreStamp';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/**
 * What a paper save does to the run's detail columns (MYK9-3789). The sheet records none of
 * them, so a correction of a scored run keeps what is stored: area and element times, find
 * counts, finish errors and points. The paper sheet has one total, so area times go when the
 * total changes, since they no longer add up to it. A run that was not scored starts clean,
 * and so does one corrected to Absent: that dog did not run.
 */
export function paperSaveDetail(
  current: ReplicatedEntry,
  result: PaperResult,
  totalSeconds: number,
  areaLimits: number[] = []
): Partial<ReplicatedEntry> {
  if (result === 'ABS' || !(current.is_scored ?? current.isScored)) {
    return SCORE_DETAIL_CLEAR_FIELDS;
  }
  const stored = Number(current.search_time_seconds ?? current.searchTimeSeconds ?? 0);
  if (Math.round(stored * 100) !== Math.round(totalSeconds * 100)) return AREA_TIME_CLEAR_FIELDS;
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
