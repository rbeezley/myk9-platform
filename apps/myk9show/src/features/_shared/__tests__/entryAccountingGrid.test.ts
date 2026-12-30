/**
 * MYK9-645 round 5 — the equivalences, asserted over the WHOLE grid.
 *
 * Three rounds of this issue each fixed one branch of "is this dog going to
 * run?" and left a sibling standing: `moved` stayed in the run order after the
 * counts dropped it; then an unscored `absent`-RESULT row stayed in the order
 * after being counted as accounted; then a withdrawn row with a stale
 * `check_in_status: 'in-ring'` was announced as the dog in the ring while
 * listed under Not running. Each was found by a reader, not by a test, because
 * every test named one example (LESSONS `discriminator-branches`).
 *
 * So this file does not name examples. It walks every
 * entry_status x result_status x check_in_status x is_scored combination the
 * database can hold and asserts the invariants that make one rule one rule:
 *
 *   pending     <=> isRunnableEntry
 *   completed   <=> expected AND accounted
 *   not_running <=> NOT expected
 *   in the run queue      <=> isRunnableEntry
 *   announced as in-ring  ==> isRunnableEntry
 */
import { describe, it, expect } from 'vitest';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import {
  classifyEntries,
  classifyEntry,
  countEntryAccounting,
  isAccountedFor,
  isExpectedEntry,
  isAwaitingApproval,
  isRunnableEntry,
  type EntryAccountingFields,
} from '../entryAccounting';
import {
  inRingReplicated,
  pendingReplicatedByRunOrder,
} from '@/features/at-show/replicatedRunQueue';

/**
 * The live CHECK constraints, pasted verbatim so a constraint change shows up
 * as a diff in this file rather than as a grid that quietly stops covering it.
 *
 * Captured 2026-09-17 from the `myk9-platform` project (result_status then extended by
 * MYK9-1011's migration 20261011003700, which adds 'disqualified') (`sojmvhhwsjxmfistvzbe`):
 *
 *   select conname, pg_get_constraintdef(oid)
 *   from pg_constraint
 *   where conrelid = 'public.entries'::regclass and contype = 'c';
 *
 * Handwritten arrays had already drifted from these by four values --
 * `scratch_requested` / `move_up_requested` (the underscore twins of the hyphen
 * forms; MYK9-719 later retired both scratch-request spellings and MYK9-1929 the
 * move-up one; the pasted text below is the 2026-09-17 capture minus that value), `check_in_status: 'completed'` and `result_status: 'withdrawn'` --
 * which is exactly the drift this grid exists to catch, so they are parsed out
 * of the constraint text instead of retyped.
 */
const ENTRY_STATUS_CHECK = `CHECK ((entry_status = ANY (ARRAY['no-status'::text, 'draft'::text, 'submitted'::text, 'paid'::text, 'confirmed'::text, 'checked-in'::text, 'at-gate'::text, 'in-ring'::text, 'competing'::text, 'completed'::text, 'withdrawn'::text, 'scratched'::text, 'absent'::text, 'moved'::text, 'not_accepted'::text, 'pending-payment'::text, 'promotion-expired'::text, 'move-up-requested'::text])))`;

const CHECK_IN_STATUS_CHECK = `CHECK ((check_in_status = ANY (ARRAY['no-status'::text, 'checked-in'::text, 'conflict'::text, 'pulled'::text, 'at-gate'::text, 'come-to-gate'::text, 'in-ring'::text, 'completed'::text])))`;

const RESULT_STATUS_CHECK = `CHECK ((result_status = ANY (ARRAY['pending'::text, 'qualified'::text, 'nq'::text, 'absent'::text, 'excused'::text, 'disqualified'::text, 'withdrawn'::text])))`;

/** Every `'value'::text` literal in a CHECK ... = ANY (ARRAY[...]) definition. */
function allowedValues(constraintDef: string): string[] {
  return [...constraintDef.matchAll(/'([^']*)'::text/g)].map(match => match[1] as string);
}

const ENTRY_STATUSES = allowedValues(ENTRY_STATUS_CHECK);

/**
 * The show-day axis, where `pulled` and `in-ring` actually live. `undefined`
 * leads: both nullable columns are unset on most real rows, and "unset" is a
 * case the predicates must handle, not a value the constraint lists.
 */
const CHECK_IN_STATUSES: (string | undefined)[] = [
  undefined,
  ...allowedValues(CHECK_IN_STATUS_CHECK),
];

const RESULT_STATUSES: (string | undefined)[] = [undefined, ...allowedValues(RESULT_STATUS_CHECK)];

interface Combination {
  label: string;
  row: ReplicatedEntry;
}

function grid(): Combination[] {
  const combos: Combination[] = [];
  let n = 0;
  for (const entryStatus of ENTRY_STATUSES) {
    for (const checkInStatus of CHECK_IN_STATUSES) {
      for (const resultStatus of RESULT_STATUSES) {
        for (const isScored of [false, true]) {
          n += 1;
          combos.push({
            label: `entry_status=${entryStatus} check_in=${checkInStatus ?? '(unset)'} result=${resultStatus ?? '(unset)'} scored=${isScored}`,
            row: {
              id: `e${n}`,
              classId: 'class-1',
              armband: String(100 + (n % 900)),
              runOrder: n,
              entryStatus,
              isScored,
              ...(checkInStatus ? { checkInStatus } : {}),
              ...(resultStatus ? { resultStatus } : {}),
            } as ReplicatedEntry,
          });
        }
      }
    }
  }
  return combos;
}

const GRID = grid();

describe('entry accounting — one rule across the whole status grid (MYK9-645)', () => {
  it('parses the live constraint text rather than a handwritten list', () => {
    // Known-answer check on the parser itself: an unparsed constraint would
    // silently shrink the grid to nothing and every invariant below would pass.
    expect(ENTRY_STATUSES).toHaveLength(18);
    expect(ENTRY_STATUSES).toEqual(expect.arrayContaining(['move-up-requested']));
    expect(ENTRY_STATUSES).not.toContain('move_up_requested');
    // MYK9-719: the scratch-request spellings are retired from the CHECK.
    expect(ENTRY_STATUSES).not.toContain('scratch-requested');
    expect(ENTRY_STATUSES).not.toContain('scratch_requested');
    expect(CHECK_IN_STATUSES).toHaveLength(9); // 8 permitted values + unset
    expect(CHECK_IN_STATUSES).toContain('completed');
    expect(RESULT_STATUSES).toHaveLength(8); // 7 permitted values + unset
    expect(RESULT_STATUSES).toContain('withdrawn');
    // MYK9-1011: 'disqualified' joined the CHECK (20261011003700); the grid below
    // proves it behaves as 'excused' does everywhere accounting is decided.
    expect(RESULT_STATUSES).toContain('disqualified');
  });

  it('covers the real cardinality of the grid', () => {
    expect(GRID).toHaveLength(
      ENTRY_STATUSES.length * CHECK_IN_STATUSES.length * RESULT_STATUSES.length * 2
    );
    expect(GRID).toHaveLength(2592);
  });

  it('classifies pending exactly where the row is runnable', () => {
    const mismatches = GRID.filter(
      ({ row }) => (classifyEntry(row) === 'pending') !== isRunnableEntry(row)
    ).map(c => c.label);
    expect(mismatches).toEqual([]);
  });

  it('classifies completed exactly where the row is expected and accounted', () => {
    const mismatches = GRID.filter(
      ({ row }) =>
        (classifyEntry(row) === 'completed') !== (isExpectedEntry(row) && isAccountedFor(row))
    ).map(c => c.label);
    expect(mismatches).toEqual([]);
  });

  it('classifies not_running exactly where the row is not expected', () => {
    const mismatches = GRID.filter(
      ({ row }) => (classifyEntry(row) === 'not_running') !== !isExpectedEntry(row)
    ).map(c => c.label);
    expect(mismatches).toEqual([]);
  });

  it('puts a row in the run queue exactly when it is runnable', () => {
    // One row at a time: `pendingReplicatedByRunOrder` also drops the in-ring
    // dog from the WAITING list, which is an ordering rule, not membership --
    // so membership is read as "queued or announced in the ring".
    const mismatches = GRID.filter(({ row }) => {
      const queued = pendingReplicatedByRunOrder([row]).length === 1;
      const inRing = inRingReplicated([row]) !== null;
      // MYK9-996: the QUEUE is stricter than `isRunnableEntry` in exactly one
      // place. A dog marked 'completed' (check-in, or lifecycle with no check-in) has run, so it holds no
      // place in line even though the accounting (which mirrors the server's
      // is_scored-based `complete` predicate) still lists it as pending.
      const hasRunAtGate =
        (row.checkInStatus ?? row.check_in_status ?? row.entryStatus ?? row.entry_status) ===
        'completed';
      // MYK9-2391: and a Pending (not yet approved) dog holds no place either.
      const shouldQueue = isRunnableEntry(row) && !isAwaitingApproval(row) && !hasRunAtGate;
      return queued || inRing ? !shouldQueue : shouldQueue;
    }).map(c => c.label);
    expect(mismatches).toEqual([]);
  });

  it('a Pending entry stays counted and badged as pending, though it is not in the running line (MYK9-2391)', () => {
    const pendingRows = ['pending', 'submitted', 'draft', 'no-status', 'paid'].map(
      (entryStatus, index) =>
        ({ id: `p${index}`, entryStatus }) as EntryAccountingFields & { id: string }
    );
    const groups = classifyEntries(pendingRows);
    expect(Object.values(groups)).toEqual(pendingRows.map(() => 'pending'));
    expect(countEntryAccounting(pendingRows).expected).toBe(pendingRows.length);
    expect(pendingRows.filter(isAwaitingApproval)).toEqual(pendingRows);
    expect(pendingRows.filter(isRunnableEntry)).toEqual(pendingRows);
    expect(isAwaitingApproval({ entryStatus: 'confirmed' })).toBe(false);
    // A missing (SQL NULL) status is not Pending; neither is a blank one.
    expect(isAwaitingApproval({})).toBe(false);
    expect(isAwaitingApproval({ entryStatus: '' })).toBe(false);
  });

  // MYK9-3733, MYK9-3748: an unpaid offer or wait-listed entry is left off until accepted, so
  // unlike other Pending rows it is not counted. It still reads as awaiting approval.
  it('does not count an unpaid offer or a wait-listed entry', () => {
    const offers = ['pending-payment', 'promotion-expired', 'waitlisted'].map(
      (entryStatus, index) =>
        ({ id: `o${index}`, entryStatus }) as EntryAccountingFields & { id: string }
    );
    expect(Object.values(classifyEntries(offers))).toEqual([
      'not_running',
      'not_running',
      'not_running',
    ]);
    expect(countEntryAccounting(offers).expected).toBe(0);
    expect(offers.filter(isAwaitingApproval)).toEqual(offers);
    expect(offers.filter(isRunnableEntry)).toEqual([]);
  });

  it('never announces a non-runnable row as the dog in the ring', () => {
    const mismatches = GRID.filter(
      ({ row }) => inRingReplicated([row]) !== null && !isRunnableEntry(row)
    ).map(c => c.label);
    expect(mismatches).toEqual([]);
  });

  it('counts expected and accounted consistently with the classification', () => {
    const counts = countEntryAccounting(GRID.map(c => c.row));
    const groups = GRID.map(c => classifyEntry(c.row));

    expect(counts.expected).toBe(groups.filter(g => g !== 'not_running').length);
    expect(counts.accounted).toBe(groups.filter(g => g === 'completed').length);
    expect(counts.expected - counts.accounted).toBe(groups.filter(g => g === 'pending').length);
  });
});
