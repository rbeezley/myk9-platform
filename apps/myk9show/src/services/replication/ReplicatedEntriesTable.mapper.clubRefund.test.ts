/**
 * MYK9-2303: what the club paid back survives every hop from the replicated view row to the dog's
 * payment status on the Financial Report. Starts from the VIEW key, so a dropped hop turns it red.
 */
import { describe, expect, it } from 'vitest';
import { mapReportEntries } from '@/pages/secretary/ReportsPage/reportDataMapping';
import { mapReplicatedEntryToDbRow } from '@/services/mappers/entryMappers';
import type { ReportDbEntry } from '@/lib/reports/types';
import { rowToEntry, type EntryRow } from './ReplicatedEntriesTable.mapper';

describe('club_refunded_amount survives the replica hops (MYK9-2303)', () => {
  it('reaches the report entry', () => {
    const row = {
      id: 'entry-1',
      payment_status: 'paid',
      entry_fee: 50,
      club_refunded_amount: 12.5,
    };
    const dbRow = mapReplicatedEntryToDbRow(rowToEntry(row as unknown as EntryRow));
    expect(dbRow.club_refunded_amount).toBe(12.5);
    const [reportEntry] = mapReportEntries([dbRow as unknown as ReportDbEntry]);
    expect(reportEntry.clubRefundedAmount).toBe(12.5);
  });
});
