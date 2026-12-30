import {
  AREA_TIME_CLEAR_FIELDS,
  SCORE_DETAIL_CLEAR_FIELDS,
} from '@/services/replication/scoreResetFields';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/**
 * What a paper save does to the run's detail columns (MYK9-3789). The sheet records none of
 * them, so a correction of a scored run keeps what is stored: area and element times, find
 * counts, finish errors and points. The paper sheet has one total, so area times go when the total changes, since they no
 * longer add up to it. A run that was not scored starts clean.
 */
export function paperSaveDetail(
  current: ReplicatedEntry,
  totalSeconds: number
): Partial<ReplicatedEntry> {
  if (!(current.is_scored ?? current.isScored)) return SCORE_DETAIL_CLEAR_FIELDS;
  const stored = Number(current.search_time_seconds ?? current.searchTimeSeconds ?? 0);
  const sameTotal = Math.round(stored * 100) === Math.round(totalSeconds * 100);
  return sameTotal ? {} : AREA_TIME_CLEAR_FIELDS;
}
