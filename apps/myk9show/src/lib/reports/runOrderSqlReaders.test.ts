import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isInQueue, isInRingEntry } from '@myk9/ringside/run-queue';
import { rowToEntry, type EntryRow } from '@/services/replication/ReplicatedEntriesTable.mapper';
import {
  pendingReplicatedByRunOrder,
  toRunQueueEntry,
} from '@/features/at-show/replicatedRunQueue';
import { compareRunOrder } from '../../../../../supabase/functions/_shared/runOrder';

/**
 * MYK9-2631: the three SQL readers that list running dogs (the server's place in line, the TV
 * board, the saved packet) follow the TypeScript run-order rule. SQL cannot import
 * `runOrder.ts`, so both sides are judged on one fixture: the `$fixture$` block of the behavioural
 * SQL test, which CI loads into `entries` and runs the installed functions over. Here the same
 * rows go through the TypeScript chain and must produce that test's `$expected$` block. Change
 * the rule on either side and that side's test goes red.
 */

interface FixtureRow {
  n: number;
  key: string;
  armband: string | null;
  run_order: number | null;
  is_scored?: boolean;
  is_in_ring?: boolean;
  check_in_status?: string;
  entry_status?: string;
  result_status?: string;
  held?: boolean;
}

interface Expected {
  places: Record<string, number>;
  tv: string[];
  tv_in_ring: string[];
  packet: string[];
}

const SQL_TEST = resolve(
  __dirname,
  '../../../../../supabase/tests/myk9_2631_run_order_sql_readers_test.sql'
);

function block<T>(sql: string, tag: string): T {
  const match = new RegExp(`\\$${tag}\\$\\n([\\s\\S]*?)\\$${tag}\\$::jsonb`).exec(sql);
  if (!match?.[1]) throw new Error(`no $${tag}$ block in the SQL test`);
  return JSON.parse(match[1]) as T;
}

const sql = readFileSync(SQL_TEST, 'utf8');
const fixture = block<FixtureRow[]>(sql, 'fixture');
const expected = block<Expected>(sql, 'expected');

const entryId = (row: FixtureRow) => `00000000-0000-0000-2631-${String(row.n).padStart(12, '0')}`;

/** The `entries` row the SQL test inserts (same defaults), as a replicated read returns it. */
function toEntryRow(row: FixtureRow, overrides: Partial<FixtureRow> = {}): EntryRow {
  const merged = { ...row, ...overrides };
  return {
    id: entryId(row),
    class_id: 'class',
    armband: merged.armband,
    run_order: merged.run_order,
    is_scored: merged.is_scored ?? false,
    is_in_ring: merged.is_in_ring ?? false,
    check_in_status: merged.check_in_status ?? 'no-status',
    entry_status: merged.entry_status ?? 'confirmed',
    result_status: merged.result_status ?? 'pending',
    deleted_at: null,
    awaiting_registration_number: merged.held === true,
  } as unknown as EntryRow;
}

const keyOf = new Map(fixture.map(row => [entryId(row), row.key]));
const byRunOrder = (a: FixtureRow, b: FixtureRow) =>
  compareRunOrder(
    { id: entryId(a), runOrder: a.run_order, armband: a.armband },
    { id: entryId(b), runOrder: b.run_order, armband: b.armband }
  );
const queueRow = (row: FixtureRow, overrides?: Partial<FixtureRow>) =>
  toRunQueueEntry(rowToEntry(toEntryRow(row, overrides)));

/**
 * The TV board's own display row: scoring a dog marks it scored and its check-in completed
 * (`transitionToCompleted`) but leaves it flagged in the ring until the next dog is called, and the
 * board keeps it as the in-ring dog until then. Only the score and that completed check-in are set
 * aside; any other reason not to run still takes it off. It holds no place in line.
 */
const scoredInRing = (row: FixtureRow) =>
  row.is_scored === true &&
  row.is_in_ring === true &&
  isInQueue(
    queueRow(row, {
      is_scored: false,
      check_in_status: row.check_in_status === 'completed' ? 'no-status' : row.check_in_status,
    })
  );

describe('the SQL readers follow the shared run order (MYK9-2631)', () => {
  it('loads the 1a status table and the server-only cases', () => {
    const armbands = fixture.map(row => row.armband);
    for (const armband of ['201', '202', '203', '204', '205', '206', '207', '208', '209']) {
      expect(armbands).toContain(armband);
    }
    expect(fixture.some(row => row.held)).toBe(true);
    expect(fixture.some(row => row.armband === null && row.run_order === null)).toBe(true);
  });

  it('place in line: the ringside queue, places only for dogs with a run order', () => {
    const queue = pendingReplicatedByRunOrder(fixture.map(row => rowToEntry(toEntryRow(row))));
    const places: Record<string, number> = {};
    queue.forEach((entry, index) => {
      const row = fixture.find(item => entryId(item) === entry.id)!;
      if (row.run_order) places[row.key] = index + 1;
    });
    expect(places).toEqual(expected.places);
  });

  it('TV board: the dogs in line (waiting or in the ring), in the shared order', () => {
    const board = fixture
      .filter(row => isInQueue(queueRow(row)) || scoredInRing(row))
      .sort(byRunOrder);
    expect(board.map(row => row.key)).toEqual(expected.tv);
    expect(
      board.filter(row => isInRingEntry(queueRow(row)) || scoredInRing(row)).map(row => row.key)
    ).toEqual(expected.tv_in_ring);
  });

  it('packet: every entry that is not held, in the shared order', () => {
    expect(
      fixture
        .filter(row => !row.held)
        .sort(byRunOrder)
        .map(row => row.key)
    ).toEqual(expected.packet);
  });

  it('ids in the fixture are unique, so the id tie-break is real', () => {
    expect(new Set(fixture.map(row => row.n)).size).toBe(fixture.length);
    expect(keyOf.size).toBe(fixture.length);
  });
});
