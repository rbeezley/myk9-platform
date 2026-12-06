/**
 * MYK9-2786: `is_finished` on the replica path — view row -> replica -> read row -> the
 * exhibitor's entry store — and never back up to the server.
 *
 * The view says the dog is done in its class without saying which outcome, so it arrives while
 * `result_status` is still withheld. It is a view column, not an `entries` column, so a whole-row
 * upload that carried it would fail the write.
 */
import { describe, expect, it } from 'vitest';

import { entryToSupabaseRow, rowToEntry, type EntryRow } from './ReplicatedEntriesTable.mapper';
import { mapReplicatedEntryToDbRow } from '@/services/mappers/entryMappers';
import { replicatedToEntry } from '@/store/entry-store-helpers';

const minimalRow = { id: 'entry-1', entry_status: 'confirmed' } as unknown as EntryRow;

describe('is_finished on the replica path', () => {
  it('reads the flag off the view row under both casings', () => {
    const entry = rowToEntry({ ...minimalRow, is_finished: true } as unknown as EntryRow);
    expect(entry.isFinished).toBe(true);
    expect(entry.is_finished).toBe(true);
  });

  it('is undefined when the view does not have the column yet (pre-push)', () => {
    expect(rowToEntry(minimalRow).isFinished).toBeUndefined();
  });

  it('reaches the read row and the entry store, with the result still withheld', () => {
    const entry = rowToEntry({
      ...minimalRow,
      result_status: null,
      is_scored: false,
      is_finished: true,
    } as unknown as EntryRow);
    expect(mapReplicatedEntryToDbRow(entry).is_finished).toBe(true);
    expect(replicatedToEntry(entry).isFinished).toBe(true);
    expect(replicatedToEntry(rowToEntry(minimalRow)).isFinished).toBeUndefined();
  });

  it('is never written back to entries on a whole-row upload', () => {
    const upload = entryToSupabaseRow(
      rowToEntry({ ...minimalRow, is_finished: true } as unknown as EntryRow)
    );
    expect(upload).not.toHaveProperty('is_finished');
    expect(upload).not.toHaveProperty('isFinished');
  });
});
