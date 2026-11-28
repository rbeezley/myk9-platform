/**
 * MYK9-2114: the Edit show form opens from the show read by getShowById, which turns the
 * replicated row into a DB-shaped row (mapReplicatedShowToDbRow) and then a Show
 * (mapDatabaseToShow). A note to exhibitors the replicated row holds must survive both, or the
 * form reopens empty and a retyped note diffs as "changed" against a copy that already has it.
 */
import { describe, expect, it } from 'vitest';
import { mapDatabaseToShow, mapReplicatedShowToDbRow } from '@/services/mappers/showMappers';
import type { ReplicatedShow } from '@/services/replication/replicatedShowTypes';

const REPLICATED: ReplicatedShow = {
  id: 'show-1',
  name: 'Fall Trial',
  organization: 'AKC',
  startDate: '2026-11-07',
  endDate: '2026-11-08',
};

describe('the saved note to exhibitors reads back (MYK9-2114)', () => {
  it('puts the replicated note on the DB-shaped row', () => {
    const row = mapReplicatedShowToDbRow({
      ...REPLICATED,
      confirmationMessage: 'Park in the north lot.',
    });
    expect(row.confirmation_message).toBe('Park in the north lot.');
  });

  it('reaches the Show the Edit show form opens from', () => {
    const row = mapReplicatedShowToDbRow({
      ...REPLICATED,
      confirmationMessage: 'Park in the north lot.',
    });
    const show = mapDatabaseToShow(row as Parameters<typeof mapDatabaseToShow>[0]);
    expect(show.confirmationMessage).toBe('Park in the north lot.');
  });

  it('reads as no note when the replicated row has none', () => {
    const row = mapReplicatedShowToDbRow(REPLICATED);
    expect(row.confirmation_message).toBeNull();
  });
});
