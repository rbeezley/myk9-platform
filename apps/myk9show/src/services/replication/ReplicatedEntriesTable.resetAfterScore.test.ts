/**
 * MYK9-3634: a judge resets the score they just saved. The acknowledged row is
 * clean at the server's version but still holds the device's own copy, which has
 * no placement: the server computed that as the score landed. A download that
 * reads the same version after the reset must not ask "scored two ways".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureConflictSurfacing } from '@myk9/replication';
import { ReplicatedEntriesTable, type ReplicatedEntry } from './ReplicatedEntriesTable';
import { supabase } from '@/services/database/supabaseClient';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const SHOW = 'show-1';
const ID = 'entry-1';
const SCORED_AT = '2026-10-08T01:54:59.000Z';

/** The device's copy once its score is acknowledged: no placement. */
const scoredOnDevice = {
  id: ID,
  showId: SHOW,
  classId: 'class-1',
  dogId: 'dog-1',
  armband: '200',
  entryStatus: 'confirmed',
  isScored: true,
  is_scored: true,
  resultStatus: 'qualified',
  result_status: 'qualified',
  searchTimeSeconds: 62.03,
  search_time_seconds: 62.03,
  scoringCompletedAt: SCORED_AT,
  scoring_completed_at: SCORED_AT,
} as ReplicatedEntry;

/** The same version as the server holds it, placement and all. */
const serverRow = (overrides: Record<string, unknown> = {}) => ({
  id: ID,
  show_id: SHOW,
  class_id: 'class-1',
  dog_id: 'dog-1',
  armband: '200',
  entry_status: 'confirmed',
  is_scored: true,
  result_status: 'qualified',
  search_time_seconds: 62.03,
  scoring_completed_at: '2026-10-08T01:54:59+00:00',
  final_placement: 1,
  version: 6,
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

/** What Reset score writes (features/at-show/clearEntryScore.ts). */
const RESET: Partial<ReplicatedEntry> = {
  isScored: false,
  is_scored: false,
  resultStatus: 'pending',
  result_status: 'pending',
  searchTimeSeconds: 0,
  search_time_seconds: 0,
  finalPlacement: null,
  scoringCompletedAt: null,
  scoring_completed_at: null,
};

describe('a download after a change to a just-saved score (MYK9-3634)', () => {
  let table: ReplicatedEntriesTable;

  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    vi.mocked(supabase.from).mockReset();
    configureConflictSurfacing(true);
    table = new ReplicatedEntriesTable();
    await table.clearCache();
    await table.batchSet([scoredOnDevice], new Map([[ID, 6]]));
  });

  afterEach(async () => {
    configureConflictSurfacing(false);
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('keeps a reset without asking when the server has not moved', async () => {
    await table.updateEntry(ID, RESET);
    mockServerRows([serverRow()]);

    await table.sync(SHOW);

    expect(await table.getConflictedRows()).toEqual([]);
    expect((await table.get(ID))?.resultStatus).toBe('pending');
    expect((await table.get(ID))?.finalPlacement).toBeNull();
  });

  it('keeps a corrected score and takes the placement the server added', async () => {
    await table.updateEntry(ID, { resultStatus: 'nq', result_status: 'nq' });
    mockServerRows([serverRow()]);

    await table.sync(SHOW);

    expect(await table.getConflictedRows()).toEqual([]);
    expect((await table.get(ID))?.resultStatus).toBe('nq');
    expect((await table.get(ID))?.finalPlacement).toBe('1');
  });

  it('still asks when someone else moved the server row', async () => {
    await table.updateEntry(ID, RESET);
    mockServerRows([serverRow({ result_status: 'absent', version: 7 })]);

    await table.sync(SHOW);

    expect((await table.getConflictedRows())[0]?.fields).toContain('resultStatus');
  });
});
