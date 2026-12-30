/**
 * Everything a paper save replaces on an entry, as one comparable string (MYK9-3761). A save or
 * clear is refused when the stored row no longer matches what the open form loaded. The
 * completion time is left out: the server spells it differently from the device.
 */
import { SCORE_DETAIL_CLEAR_FIELDS } from '@/services/replication/scoreResetFields';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/** A save or clear the desk refused, with words to show the secretary. */
export class ScoreRefusedError extends Error {}

export class ScoreChangedError extends ScoreRefusedError {
  constructor() {
    super('Its score changed after this form opened. Press Cancel, then check it before saving.');
  }
}

/** MYK9-3786: the dog was pulled or withdrawn while its form was open. */
export class PulledSinceOpenError extends ScoreRefusedError {
  constructor() {
    super('It was pulled after this form opened. Press Cancel, then check it before saving.');
  }
}

export function scoreStamp(entry: ReplicatedEntry): string {
  const row = entry as unknown as Record<string, unknown>;
  const status = entry.result_status || entry.resultStatus;
  const fields = [
    status === 'pending' ? null : status,
    entry.search_time_seconds ?? entry.searchTimeSeconds,
    entry.total_faults ?? entry.totalFaults,
    entry.disqualification_reason,
    ...Object.keys(SCORE_DETAIL_CLEAR_FIELDS).map(key => row[key]),
  ];
  // A missing value is not a 0. A numeric column may arrive as text.
  return JSON.stringify(
    fields.map(value => {
      if (value == null || value === '') return null;
      return Number.isNaN(Number(value)) ? value : Number(value);
    })
  );
}
