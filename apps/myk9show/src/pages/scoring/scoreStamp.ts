/**
 * Everything a paper save replaces on an entry, as one comparable string (MYK9-3761). An open
 * form compares it with the one it loaded, so a corrected area time or find count counts as a
 * newer score, not only a changed result or total. The completion time is left out: the server
 * spells it differently from the device, and it says nothing about the score.
 */
import { SCORE_DETAIL_CLEAR_FIELDS } from '@/services/replication/scoreResetFields';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

export function scoreStamp(entry: ReplicatedEntry): string {
  const row = entry as unknown as Record<string, unknown>;
  const fields = [
    entry.result_status || entry.resultStatus,
    entry.search_time_seconds ?? entry.searchTimeSeconds,
    entry.total_faults ?? entry.totalFaults,
    entry.disqualification_reason,
    ...Object.keys(SCORE_DETAIL_CLEAR_FIELDS).map(key => row[key]),
  ];
  // Blank, null and 0 are one value: the columns default to 0 and a clear writes null. A
  // numeric column may arrive as text.
  return JSON.stringify(
    fields.map(value =>
      value == null || value === '' || value === 'pending'
        ? 0
        : Number.isNaN(Number(value))
          ? value
          : Number(value)
    )
  );
}
