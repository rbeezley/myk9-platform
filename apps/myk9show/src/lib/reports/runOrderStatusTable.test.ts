import { describe, expect, it } from 'vitest';
import {
  compareByRunOrder,
  isInQueue,
  isInRingEntry,
  notRunningReasonOf,
  type RunQueueEntry,
} from '@myk9/ringside/run-queue';
import { buildShowMapTree } from '@/features/show-map/showMapTree';
import {
  classEntriesForClass,
  runStatusDisplay,
} from '@/features/show-map/cockpit/cockpitClassEntries';
import { tvNextUp } from '@/pages/TVDisplay/tvNextUp';
import type { TVEntry } from '@/pages/TVDisplay/types';
import type { DbClass, DbEntry, DbTrial } from '@/types/database-mappings';
import type { Show } from '@/types/show-types';
import { sheetEntryState } from '../../../../../supabase/functions/_shared/trialPacket/renderer/sheetEntryRule';
import { toRunQueueEntry } from '@/features/at-show/replicatedRunQueue';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable.mapper';
import { toShowEntryQueueRow } from '@/utils/showEntryRunQueue';
import type { ShowEntry } from '@/store/entry-store-types';
import { sheetPositions } from '../../../../../supabase/functions/_shared/trialPacket/renderer/emergencyTrialPacket';
import type { PacketReportEntry } from '../../../../../supabase/functions/_shared/trialPacket/renderer/types';
import { queueCheckInStatus, type NotificationEntryRow } from '@/hooks/queueCheckInStatus';
import { sortByRunOrder } from './reportUtils';
import { selectPacketPages, toScoresheetModel } from './toScoresheetModel';
import type { ReportDataSet, ReportEntry } from './types';

/**
 * MYK9-2630, the status table of `docs/plan-one-rule-one-place.md` (Testing, Rule 1): one table of
 * entry status x check-in x result x scored, with run orders 0, missing and shared, run through
 * every TypeScript surface that lists running dogs. Show Desk, the check-in sheet, the score sheet,
 * the reports, the TV board and Ringside's run queue must list the same dogs, in the same order,
 * with the same word for each dog that will not run. Precedence is the owner's R1-a: withdrawn,
 * then absent, then pulled, then Pending.
 */

const show = {
  id: 'show-1',
  name: 'Spring Trial',
  clubName: 'Demo Scent Work Club',
  organization: 'AKC',
  startDate: '2026-04-12',
  endDate: '2026-04-12',
} as Show;
const trial = {
  id: 'trial-1',
  date: '2026-04-12',
  trial_number: 1,
  registry_id: 'AKC',
  event_number: null,
  name: null,
} as unknown as DbTrial;
const classData = {
  id: 'class-1',
  trial_id: trial.id,
  element: 'Exterior',
  level: 'Excellent',
  section: 'A',
  class_number: null,
  display_order: 1,
  time_limit_seconds: 120,
  num_areas: 1,
  status: 'scheduled',
} as unknown as DbClass;

interface Row {
  armband: number;
  runOrder: number | null;
  entryStatus?: string;
  checkIn?: string;
  result?: string;
  scored?: boolean;
  /** The word every surface prints for a dog that will not run; '' for a runner. */
  expected: string;
}

/** Listed rows. Run orders 0, missing and shared are among the runners. */
const TABLE: Row[] = [
  { armband: 201, runOrder: 3, expected: '' },
  { armband: 202, runOrder: 1, checkIn: 'checked-in', expected: '' },
  // Missing run order: the armband takes its place, so it runs after every run order below 203.
  { armband: 203, runOrder: null, expected: '' },
  // Run order 0 is no run order: the armband again.
  { armband: 204, runOrder: 0, expected: '' },
  // Shares run order 3 with 201: the armband breaks the tie on every device.
  { armband: 205, runOrder: 3, expected: '' },
  { armband: 211, runOrder: 2, scored: true, result: 'qualified', expected: '' },
  // Two reasons at once: R1-a decides.
  { armband: 206, runOrder: 4, entryStatus: 'withdrawn', checkIn: 'pulled', expected: 'Withdrawn' },
  { armband: 207, runOrder: 5, entryStatus: 'absent', checkIn: 'pulled', expected: 'Absent' },
  { armband: 208, runOrder: 6, entryStatus: 'submitted', checkIn: 'pulled', expected: 'Pulled' },
  { armband: 209, runOrder: 7, entryStatus: 'scratched', expected: 'Pulled' },
  { armband: 215, runOrder: 8, entryStatus: 'paid', expected: 'Pending' },
  // A recorded result counts as the lifecycle word.
  { armband: 212, runOrder: 10, result: 'absent', expected: 'Absent' },
];

/** Never listed: the source half of a move-up, and a declined entry. */
const OFF_THE_CLASS: Row[] = [
  { armband: 213, runOrder: 11, entryStatus: 'moved', expected: '' },
  { armband: 214, runOrder: 12, entryStatus: 'not_accepted', expected: '' },
];

const ROWS = [...TABLE, ...OFF_THE_CLASS];

function dbEntry(row: Row): DbEntry {
  return {
    id: `entry-${row.armband}`,
    class_id: classData.id,
    armband: row.armband,
    run_order: row.runOrder,
    handler: 'Jamie Walker',
    entry_status: row.entryStatus ?? 'confirmed',
    check_in_status: row.checkIn ?? 'no-status',
    result_status: row.result ?? 'pending',
    is_scored: row.scored ?? false,
    dog: { call_name: `Dog${row.armband}`, breed: 'Beagle' },
  } as unknown as DbEntry;
}

const RUNNERS = TABLE.filter(row => !row.expected);
const RUNNERS_IN_ORDER = ['202', '211', '201', '205', '203', '204'];
const LISTED_IN_ORDER = [...RUNNERS_IN_ORDER, '206', '207', '208', '209', '215', '212'];

function showDeskRows(rows: Row[] = ROWS) {
  const tree = buildShowMapTree({
    show: { id: 'show-1', name: 'Show', organization: 'AKC' } as never,
    trials: [{ id: 'trial-1', trialDate: '2026-04-12', trialNumber: '1' } as never],
    classes: [
      { id: 'class-1', trialId: 'trial-1', element: 'Exterior', level: 'Excellent' } as never,
    ],
    entries: rows.map(dbEntry).map(row => ({ ...row, armband: String(row.armband) })) as never,
    entryPreviewLimit: Number.POSITIVE_INFINITY,
  });
  return classEntriesForClass('class-1', tree).map(row => ({
    armband: String(row.armband ?? ''),
    notRunning: row.notRunning ? runStatusDisplay(row).label : '',
    place: row.place,
    state: row.state,
    counted: row.counted,
  }));
}

function sheetRows(kind: 'check-in' | 'score-recording', rows: Row[] = ROWS) {
  const dataset: ReportDataSet = {
    show,
    pages: [{ trial, classData, entries: rows.map(dbEntry) }],
  };
  return selectPacketPages(toScoresheetModel(dataset, 'run-order'), kind).pages.flatMap(page =>
    page.entries.map(item => ({
      armband: String(item.armband ?? ''),
      notRunning: item.notRunningLabel ?? '',
    }))
  );
}

describe('one run-order rule on every surface (MYK9-2630)', () => {
  it('Show Desk and the check-in sheet list the same dogs, in one order, with one word each', () => {
    const expected = LISTED_IN_ORDER.map(armband => [
      armband,
      TABLE.find(row => String(row.armband) === armband)?.expected,
    ]);
    expect(showDeskRows().map(row => [row.armband, row.notRunning])).toEqual(expected);
    expect(sheetRows('check-in').map(row => [row.armband, row.notRunning])).toEqual(expected);
  });

  it('the score sheet lists the runners only, in the same order', () => {
    expect(sheetRows('score-recording').map(row => row.armband)).toEqual(RUNNERS_IN_ORDER);
  });

  it('the shared sheet rule gives every row the word in the table, and lists none off the class', () => {
    for (const row of ROWS) {
      const state = sheetEntryState({
        entryStatus: row.entryStatus ?? 'confirmed',
        checkInStatus: row.checkIn ?? 'no-status',
        resultStatus: row.result ?? 'pending',
      });
      expect(state.listed, String(row.armband)).toBe(!OFF_THE_CLASS.includes(row));
      if (state.listed) expect(state.notRunningLabel ?? '', String(row.armband)).toBe(row.expected);
    }
  });

  it("Ringside's run queue words a lifecycle or check-in reason the same way", () => {
    for (const row of TABLE.filter(item => !item.result && item.expected !== 'Pending')) {
      const reason = notRunningReasonOf(row.entryStatus ?? 'confirmed', row.checkIn ?? 'no-status');
      const word = reason ? reason[0]!.toUpperCase() + reason.slice(1) : '';
      expect(word, String(row.armband)).toBe(row.expected);
    }
  });

  it('the reports, the TV board and the run queue put the runners in the same order', () => {
    const reports = sortByRunOrder(
      RUNNERS.map(row => ({
        id: `entry-${row.armband}`,
        armband: String(row.armband),
        runOrder: row.runOrder,
      })) as ReportEntry[]
    ).map(entry => entry.armband);
    const tv = tvNextUp(
      RUNNERS.map(row => ({
        id: `entry-${row.armband}`,
        armband: String(row.armband),
        runOrder: row.runOrder,
        isInRing: false,
        isScored: false,
      })) as TVEntry[],
      RUNNERS.length
    ).map(entry => entry.armband);
    const queue = RUNNERS.map((row): RunQueueEntry => ({
      id: `entry-${row.armband}`,
      armband: row.armband,
      exhibitorOrder: row.runOrder,
    }))
      .sort(compareByRunOrder)
      .map(entry => String(entry.armband));
    expect(reports).toEqual(RUNNERS_IN_ORDER);
    expect(tv).toEqual(RUNNERS_IN_ORDER);
    expect(queue).toEqual(RUNNERS_IN_ORDER);
  });

  it('a dog with neither run order nor armband sorts last everywhere, never first (MYK9-243)', () => {
    const queue = [
      { id: 'b', armband: 5, exhibitorOrder: 2 },
      { id: 'a', armband: null, exhibitorOrder: null },
      { id: 'c', armband: 1, exhibitorOrder: 1 },
    ].sort(compareByRunOrder);
    expect(queue.map(entry => entry.id)).toEqual(['c', 'b', 'a']);
    const reports = sortByRunOrder([
      { id: 'b', armband: '5', runOrder: 2 },
      { id: 'a', armband: null, runOrder: null },
      { id: 'c', armband: '1', runOrder: 1 },
    ] as ReportEntry[]);
    expect(reports.map(entry => entry.id)).toEqual(['c', 'b', 'a']);
  });

  it('every queue adapter puts the same dogs in line (one builder, MYK9-2630)', () => {
    const held: Row = { armband: 216, runOrder: 11, expected: '' };
    for (const row of [...TABLE, held]) {
      const db = dbEntry(row) as unknown as Record<string, unknown>;
      const inLine = row !== held && !row.expected && !row.scored;
      const replicated = toRunQueueEntry({
        id: String(db.id),
        armband: String(row.armband),
        runOrder: row.runOrder,
        entryStatus: String(db.entry_status),
        checkInStatus: String(db.check_in_status),
        resultStatus: String(db.result_status),
        isScored: db.is_scored === true,
        awaitingRegistrationNumber: row === held,
      } as ReplicatedEntry);
      expect(isInQueue(replicated), `replicated ${row.armband}`).toBe(inLine);
      // The notification read carries no held flag (the server's places leave held dogs out).
      if (row === held) continue;
      const notification = queueCheckInStatus({
        id: String(db.id),
        entry_status: String(db.entry_status),
        check_in_status: String(db.check_in_status),
        result_status: String(db.result_status),
        is_scored: db.is_scored === true,
      } as NotificationEntryRow);
      expect(notification !== 'pulled', `notification ${row.armband}`).toBe(inLine);
    }
    // Show Desk: places for exactly the dogs in line, none for a dog with a reason not to run.
    expect(
      showDeskRows()
        .filter(row => row.place !== null)
        .map(row => row.armband)
    ).toEqual(RUNNERS_IN_ORDER.filter(armband => armband !== '211'));
  });

  it('a lifecycle with no check-in speaks for itself on every adapter (Codex round 3)', () => {
    const cases = [
      // A finished dog with no score flag is not waiting, so never "next up".
      { entryStatus: 'completed', inLine: false, inRing: false },
      // A lifecycle-only in-ring dog is in the ring on the list and in notifications alike.
      { entryStatus: 'in-ring', inLine: true, inRing: true },
      // `accepted` is runnable: no status yet.
      { entryStatus: 'accepted', inLine: true, inRing: false },
    ];
    for (const { entryStatus, inLine, inRing } of cases) {
      const replicated = toRunQueueEntry({
        id: `r-${entryStatus}`,
        armband: '1',
        entryStatus,
      } as unknown as ReplicatedEntry);
      expect(isInQueue(replicated) || isInRingEntry(replicated), entryStatus).toBe(inLine);
      expect(isInRingEntry(replicated), entryStatus).toBe(inRing);
      const notification = queueCheckInStatus({
        id: `n-${entryStatus}`,
        entry_status: entryStatus,
      } as NotificationEntryRow);
      expect(notification !== 'pulled', entryStatus).toBe(inLine);
      expect(notification === 'in-ring', entryStatus).toBe(inRing);
    }
  });

  it('the word follows the sheet while counts and actions follow the facts', () => {
    const desk = showDeskRows([
      // Absent beats Pulled in the word (R1-a); the row stays Pulled for its actions, as on main.
      { armband: 301, runOrder: 1, entryStatus: 'absent', checkIn: 'pulled', expected: 'Absent' },
      // Awaiting approval with an Absent result: still Pending for counts and actions.
      { armband: 302, runOrder: 2, entryStatus: 'submitted', result: 'absent', expected: 'Absent' },
    ]);
    expect(desk.map(row => [row.armband, row.notRunning, row.state, row.counted])).toEqual([
      ['301', 'Absent', 'pulled', false],
      ['302', 'Absent', 'pending', false],
    ]);
  });

  it('a recorded Withdrawn result prints Withdrawn; queues keep it as main did (owner decision open)', () => {
    const row: Row = { armband: 210, runOrder: 9, result: 'withdrawn', expected: 'Withdrawn' };
    expect(sheetRows('check-in', [row]).map(item => item.notRunning)).toEqual(['Withdrawn']);
    expect(showDeskRows([row]).map(item => [item.notRunning, item.state])).toEqual([
      ['', 'waiting'],
    ]);
  });

  it('a suffixed armband sorts beside its number on every queue adapter (Codex round 1)', () => {
    // Ids in the opposite order, so only the label can put 12 before 12A.
    const replicated = [
      { id: 'a', armband: '12A', runOrder: null, entryStatus: 'confirmed' },
      { id: 'b', armband: '12', runOrder: null, entryStatus: 'confirmed' },
    ] as unknown as ReplicatedEntry[];
    expect(
      replicated
        .map(toRunQueueEntry)
        .sort(compareByRunOrder)
        .map(entry => entry.id)
    ).toEqual(['b', 'a']);
    const showEntries = [
      { id: 'a', status: 'confirmed', registrationData: { armband: '12A', runOrder: 0 } },
      { id: 'b', status: 'confirmed', registrationData: { armband: '12', runOrder: 0 } },
    ] as unknown as ShowEntry[];
    expect(
      showEntries
        .map(toShowEntryQueueRow)
        .sort(compareByRunOrder)
        .map(entry => entry.id)
    ).toEqual(['b', 'a']);
  });

  it('numbers every runner on the sheet, leaving a dog with no run order blank (Codex round 1)', () => {
    const sorted = [
      { id: 'x', classId: 'class-1', armband: '5', runOrder: null },
      { id: 'y', classId: 'class-1', armband: '9', runOrder: 10 },
      { id: 'z', classId: 'class-1', armband: '7', runOrder: 0 },
    ] as PacketReportEntry[];
    const positions = sheetPositions(sorted);
    expect([positions.get('x'), positions.get('y'), positions.get('z')]).toEqual([
      undefined,
      2,
      undefined,
    ]);
  });
});
