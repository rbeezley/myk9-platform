/**
 * The entries subscription merges each replicated row over the previous store entry with
 * `mergeEntryData`, re-applying that entry's local-only display fields. The scoring facts must
 * survive the overlay: a scored update over an unscored entry stays scored. Moved here from the
 * retired Results readiness summary's tests (MYK9-2709), which covered this path in passing.
 */
import { describe, expect, it } from 'vitest';
import { fromAny } from '@total-typescript/shoehorn';
import { mergeEntryData, replicatedToEntry } from '@/store/classStore';
import { rowToEntry, type EntryRow } from '@/services/replication/ReplicatedEntriesTable.mapper';

const baseRow = {
  id: 'entry-1',
  class_id: 'class-1',
  armband: '100',
  handler: 'Handler',
};

describe('mergeEntryData', () => {
  it('keeps a scored update scored when it lands over an unscored entry', () => {
    // `entries.result_status` defaults to 'pending', so the unscored row carries it.
    const existing = replicatedToEntry(
      rowToEntry(
        fromAny<EntryRow, unknown>({
          ...baseRow,
          entry_status: 'confirmed',
          is_scored: false,
          result_status: 'pending',
        })
      )
    );
    const replicated = rowToEntry(
      fromAny<EntryRow, unknown>({
        ...baseRow,
        entry_status: 'completed',
        is_scored: true,
        result_status: 'qualified',
        total_score: 100,
      })
    );

    const merged = mergeEntryData(replicated, existing);

    expect(merged.isScored).toBe(true);
  });
});
