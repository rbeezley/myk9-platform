/**
 * MYK9-3629: two devices scored a dog. While the second judge chooses, a sync
 * reads the first judge's score again. Nothing changed on the server, so the
 * prompt they are answering must stay answerable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureConflictSurfacing, promptTokenOf } from '@myk9/replication';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';
import { supabase } from '@/services/database/supabaseClient';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const SHOW = 'show-1';
const ID = 'entry-1';

const serverRow = (overrides: Record<string, unknown> = {}) => ({
  id: ID,
  show_id: SHOW,
  class_id: 'class-1',
  dog_id: 'dog-1',
  armband: '200',
  entry_status: 'confirmed',
  result_status: 'qualified',
  version: 7,
  updated_at: '2026-10-08T01:54:59.031578+00:00',
  ...overrides,
});

/** A thenable query chain: every builder step returns it, awaiting yields the rows. */
function mockServerRows(rows: Record<string, unknown>[]) {
  const chain: Record<string, unknown> = {};
  for (const step of ['select', 'gt', 'or', 'order', 'eq', 'range', 'in']) {
    chain[step] = vi.fn(() => chain);
  }
  chain.then = async (resolve: (value: unknown) => unknown) =>
    resolve({ data: rows, error: null, count: rows.length });
  vi.mocked(supabase.from).mockReturnValue(chain as never);
}

describe('a sync re-reading the score a row is in conflict with (MYK9-3629)', () => {
  let table: ReplicatedEntriesTable;

  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    vi.mocked(supabase.from).mockReset();
    configureConflictSurfacing(true);
    table = new ReplicatedEntriesTable();
    await table.clearCache();
    await table.batchSet(
      [
        {
          id: ID,
          showId: SHOW,
          classId: 'class-1',
          dogId: 'dog-1',
          armband: '200',
          entryStatus: 'confirmed',
          resultStatus: 'pending',
        } as ReplicatedEntry,
      ],
      new Map([[ID, 6]])
    );
  });

  afterEach(async () => {
    configureConflictSurfacing(false);
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('leaves the open prompt answerable', async () => {
    await table.updateEntry(ID, { resultStatus: 'nq' });
    mockServerRows([serverRow()]);
    await table.sync(SHOW);
    const [shown] = await table.getConflictedRows();
    expect(shown?.fields).toContain('resultStatus');

    vi.spyOn(Date, 'now').mockReturnValue(shown!.detectedAt + 1000);
    await table.sync(SHOW);

    const [current] = await table.getConflictedRows();
    expect(promptTokenOf(current!)).toEqual(promptTokenOf(shown!));
  });

  it('still refuses the old prompt when the server score really changed', async () => {
    await table.updateEntry(ID, { resultStatus: 'nq' });
    mockServerRows([serverRow()]);
    await table.sync(SHOW);
    const [shown] = await table.getConflictedRows();

    mockServerRows([
      serverRow({
        result_status: 'absent',
        version: 8,
        updated_at: '2026-10-08T01:55:30.000000+00:00',
      }),
    ]);
    await table.sync(SHOW);

    expect(
      await table.resolveReplicationConflict(ID, 'take-remote', {
        expected: promptTokenOf(shown!),
      })
    ).toBe(false);
  });
});
