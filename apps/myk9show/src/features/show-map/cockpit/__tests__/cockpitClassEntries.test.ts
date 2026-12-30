import { describe, expect, it } from 'vitest';

import { buildShowMapTree } from '../../showMapTree';
import {
  classEntriesForClass,
  countClassEntries,
  hiddenEntryCount,
  heldClassEntries,
  filteredEntryCount,
  entriesEmptyReason,
  runQueuePreview,
  runStatusDisplay,
} from '../cockpitClassEntries';

const show = { id: 'show-1', name: 'Show', organization: 'AKC' } as never;
const trial = { id: 'trial-1', trialDate: '2026-07-20', trialNumber: '1' } as never;
const cls = { id: 'class-1', trialId: 'trial-1', element: 'Container', level: 'Novice' } as never;

function entryRow(id: string, fields: Record<string, unknown>) {
  return { id, class_id: 'class-1', entry_status: 'confirmed', dog: { call_name: id }, ...fields };
}

function rowsFor(entries: ReturnType<typeof entryRow>[], entryPreviewLimit?: number) {
  const tree = buildShowMapTree({
    show,
    trials: [trial],
    classes: [cls],
    entries,
    entryPreviewLimit: entryPreviewLimit ?? Number.POSITIVE_INFINITY,
  });
  return { tree, rows: classEntriesForClass('class-1', tree) };
}

interface Case {
  name: string;
  fields: Record<string, unknown>;
  listed: boolean;
  /** Counted as entered (the class's entryCount set). */
  counted: boolean;
  state?: string;
  result?: string | null;
}

// Every entry_status the code can write, crossed with the check-in and result axes that matter.
const CASES: Case[] = [
  { name: 'confirmed, no check-in', fields: {}, listed: true, counted: true, state: 'waiting' },
  {
    name: 'accepted, checked in',
    fields: { entry_status: 'accepted', check_in_status: 'checked-in' },
    listed: true,
    counted: true,
    state: 'waiting',
  },
  {
    name: 'in the ring',
    fields: { check_in_status: 'in-ring' },
    listed: true,
    counted: true,
    state: 'in-ring',
  },
  {
    name: 'scored qualified',
    fields: { is_scored: true, result_status: 'qualified' },
    listed: true,
    counted: true,
    state: 'scored',
    result: 'Q',
  },
  {
    name: 'scored non_qualifying reads NQ',
    fields: { is_scored: true, result_status: 'non_qualifying' },
    listed: true,
    counted: true,
    state: 'scored',
    result: 'NQ',
  },
  {
    name: 'absent result without a score',
    fields: { result_status: 'absent' },
    listed: true,
    counted: true,
    state: 'scored',
    result: 'ABS',
  },
  {
    name: 'unscored pending result shows nothing',
    fields: { result_status: 'pending' },
    listed: true,
    counted: true,
    state: 'waiting',
    result: null,
  },
  {
    name: 'pulled shows no stale result',
    fields: { check_in_status: 'pulled', is_scored: true, result_status: 'qualified' },
    listed: true,
    counted: false,
    state: 'pulled',
    result: null,
  },
  {
    name: 'scratched',
    fields: { entry_status: 'scratched' },
    listed: true,
    counted: false,
    state: 'pulled',
  },
  {
    name: 'withdrawn',
    fields: { entry_status: 'withdrawn', result_status: 'qualified' },
    listed: true,
    counted: false,
    state: 'withdrawn',
    result: null,
  },
  { name: 'absent status', fields: { entry_status: 'absent' }, listed: true, counted: false },
  { name: 'moved', fields: { entry_status: 'moved' }, listed: false, counted: false },
  { name: 'rejected', fields: { entry_status: 'not_accepted' }, listed: false, counted: false },
  {
    name: 'pending',
    fields: { entry_status: 'pending' },
    listed: true,
    counted: false,
    state: 'pending',
    result: null,
  },
  {
    name: 'submitted',
    fields: { entry_status: 'submitted' },
    listed: true,
    counted: false,
    state: 'pending',
  },
  {
    name: 'draft',
    fields: { entry_status: 'draft' },
    listed: true,
    counted: false,
    state: 'pending',
  },
  {
    name: 'paid (stays pending)',
    fields: { entry_status: 'paid' },
    listed: true,
    counted: false,
    state: 'pending',
  },
  {
    name: 'deleted',
    fields: { deleted_at: '2026-07-01T00:00:00Z' },
    listed: false,
    counted: false,
  },
];

describe('the Check-in desk fields (MYK9-1797)', () => {
  const desk = (fields: Record<string, unknown>) => {
    const row = rowsFor([entryRow('Dog', fields)]).rows[0]!;
    return [row.entryId, row.checkInValue, row.deskEditable, row.lockedReason] as const;
  };

  it('carries the entry id the desk writes by, and a settable row for an accepted unscored dog', () => {
    expect(desk({ id: 'e-1' })).toEqual(['e-1', 'no-status', true, null]);
    expect(desk({ id: 'e-2', check_in_status: 'conflict' })).toEqual([
      'e-2',
      'conflict',
      true,
      null,
    ]);
  });

  it('locks a scored run and a run in the ring, with the desk reason', () => {
    expect(desk({ id: 'e-3', is_scored: true, check_in_status: 'checked-in' })).toEqual([
      'e-3',
      'checked-in',
      false,
      'Scored, so the status is locked',
    ]);
    expect(desk({ id: 'e-4', check_in_status: 'in-ring' })).toEqual([
      'e-4',
      'in-ring',
      false,
      'In the ring, so ringside controls the status',
    ]);
  });

  it('does not offer a change on a real Pull or a withdrawn dog', () => {
    expect(desk({ id: 'e-5', entry_status: 'scratched', check_in_status: 'pulled' })[2]).toBe(
      false
    );
    expect(desk({ id: 'e-6', entry_status: 'withdrawn' })[2]).toBe(false);
  });
});

describe('a held entry (MYK9-1162, kept off the run list by MYK9-2119)', () => {
  it.each([
    ['snake_case', { awaiting_registration_number: true }],
    ['camelCase', { awaitingRegistrationNumber: true }],
  ])('is not listed or counted when the server flags it (%s)', (_label, flag) => {
    const { rows } = rowsFor([entryRow('Held', flag), entryRow('Free', {})]);
    expect(rows.map(row => row.dogName)).toEqual(['Free']);
    expect(countClassEntries(rows).entered).toBe(1);
  });

  it('lists an entry whose flag is false or absent', () => {
    const { rows } = rowsFor([
      entryRow('A', { awaiting_registration_number: false }),
      entryRow('B', {}),
    ]);
    expect(rows).toHaveLength(2);
  });
});

describe('classEntriesForClass', () => {
  it.each(CASES)('$name', ({ fields, listed, counted, state, result }) => {
    const { rows } = rowsFor([entryRow('Dog', fields)]);
    expect(rows).toHaveLength(listed ? 1 : 0);
    expect(countClassEntries(rows).entered).toBe(counted ? 1 : 0);
    if (!listed) return;
    expect(rows[0]!.counted).toBe(counted);
    if (state) expect(rows[0]!.state).toBe(state);
    if (result !== undefined) expect(rows[0]!.result).toBe(result);
  });

  it('counts scored, in the ring, still to run and not checked in over the expected set only', () => {
    const { rows } = rowsFor([
      entryRow('Scored', { is_scored: true, result_status: 'qualified' }),
      entryRow('Ring', { check_in_status: 'in-ring' }),
      entryRow('Here', { check_in_status: 'checked-in' }),
      entryRow('Gone', { check_in_status: 'no-status' }),
      entryRow('Pulled', { check_in_status: 'pulled' }),
      entryRow('Out', { entry_status: 'withdrawn', check_in_status: 'no-status' }),
      entryRow('Waiting', { entry_status: 'pending', check_in_status: 'no-status' }),
      entryRow('Rejected', { entry_status: 'not_accepted', check_in_status: 'no-status' }),
    ]);
    expect(countClassEntries(rows)).toEqual({
      entered: 4,
      scored: 1,
      notCheckedIn: 1,
    });
  });

  it('orders by run order and numbers only the dogs still in line, listing a withdrawn dog last', () => {
    const { rows } = rowsFor([
      entryRow('Third', { run_order: 4 }),
      entryRow('Withdrawn', { run_order: 1, entry_status: 'withdrawn' }),
      entryRow('Scored', { run_order: 2, is_scored: true, result_status: 'qualified' }),
      entryRow('Second', { run_order: 3 }),
      entryRow('Ring', { run_order: 5, check_in_status: 'in-ring' }),
    ]);
    expect(rows.map(row => [row.dogName, row.place])).toEqual([
      ['Scored', null],
      ['Second', 1],
      ['Third', 2],
      ['Ring', null],
      ['Withdrawn', null],
    ]);
  });

  it('lists a class mixing running, pending, withdrawn and pulled dogs, the non-running last with no order (MYK9-2388)', () => {
    const { rows } = rowsFor([
      entryRow('Pulled', { armband: '100', check_in_status: 'pulled' }),
      entryRow('Withdrawn', { armband: '101', entry_status: 'withdrawn' }),
      entryRow('Pending', { armband: '102', entry_status: 'pending' }),
      entryRow('Rejected', { armband: '103', entry_status: 'not_accepted' }),
      entryRow('Moved', { armband: '104', entry_status: 'moved' }),
      entryRow('Accepted', { armband: '105', entry_status: 'accepted' }),
      entryRow('Scored', { armband: '106', is_scored: true, result_status: 'qualified' }),
    ]);
    expect(rows.map(row => [row.dogName, runStatusDisplay(row).label, row.place])).toEqual([
      ['Accepted', 'Not checked in', 1],
      ['Scored', 'Scored', null],
      ['Pulled', 'Pulled', null],
      ['Withdrawn', 'Withdrawn', null],
      ['Pending', 'Pending', null],
    ]);
    expect(runStatusDisplay(rows[4]!).kind).toBe('muted');
    // Pending never counts as entered, never needs check-in, never enters the queue or is editable.
    expect(countClassEntries(rows)).toEqual({ entered: 2, scored: 1, notCheckedIn: 1 });
    expect(runQueuePreview(rows).nextUp.map(row => row.dogName)).toEqual(['Accepted']);
    expect(rows[4]!.deskEditable).toBe(false);
  });

  it('labels each state for the table', () => {
    const { rows } = rowsFor([
      entryRow('A', { is_scored: true }),
      entryRow('B', { check_in_status: 'in-ring' }),
      entryRow('C', {}),
      entryRow('D', { check_in_status: 'pulled' }),
      entryRow('E', { entry_status: 'withdrawn' }),
      entryRow('F', { result_status: 'absent' }),
      entryRow('G', { check_in_status: ' In-Ring ' }),
      entryRow('H', { check_in_status: 'checked-in' }),
      entryRow('I', { entry_status: 'pending' }),
    ]);
    expect(rows.map(row => runStatusDisplay(row).label)).toEqual([
      'Scored',
      'In ring',
      'Not checked in',
      'In ring',
      'Waiting',
      // Dogs that will not run list last, in run order, as on the check-in sheet: F's recorded
      // Absent result puts it in that group (MYK9-2630).
      'Pulled',
      'Withdrawn',
      'Absent',
      'Pending',
    ]);
    // Only the dog that has not turned up is drawn as an outline.
    expect(rows.filter(row => runStatusDisplay(row).outlined).map(row => row.dogName)).toEqual([
      'C',
    ]);
  });

  it('names why a list is empty: not loaded, all held, or none', () => {
    const { rows } = rowsFor([entryRow('A', {})]);
    expect(entriesEmptyReason([], 4, 0)).toBe('not-loaded');
    expect(entriesEmptyReason([], null, 0)).toBe('not-loaded');
    expect(entriesEmptyReason([], undefined, 0)).toBe('not-loaded');
    expect(entriesEmptyReason([], 0, 0)).toBe('none');
    expect(entriesEmptyReason([], 6, 6)).toBe('all-held');
    expect(entriesEmptyReason([], null, 2)).toBe('all-held');
    expect(entriesEmptyReason(rows, 4, 2)).toBe('populated');
    expect(entriesEmptyReason([], 0, 0, 2)).toBe('filtered');
    expect(entriesEmptyReason([], 3, 0, 2)).toBe('not-loaded');
  });

  it('says how many entries a capped tree left out instead of looking complete', () => {
    const entries = Array.from({ length: 5 }, (_, i) => entryRow(`Dog${i}`, { run_order: i + 1 }));
    const capped = rowsFor(entries, 3);
    expect(capped.rows).toHaveLength(3);
    expect(hiddenEntryCount('class-1', capped.tree)).toBe(2);
    expect(hiddenEntryCount('class-1', rowsFor(entries).tree)).toBe(0);
  });

  it('counts the entries held for a registration number, and only those', () => {
    const { tree, rows } = rowsFor([
      entryRow('H1', { awaiting_registration_number: true }),
      entryRow('H2', { awaitingRegistrationNumber: true }),
      entryRow('Free', {}),
    ]);
    expect(rows.map(row => row.dogName)).toEqual(['Free']);
    expect(heldClassEntries('class-1', tree)).toHaveLength(2);
    expect(heldClassEntries('nope', tree)).toHaveLength(0);
  });

  it('names the held dogs and says which still hold the class open (MYK9-3732)', () => {
    const held = { awaiting_registration_number: true };
    const { tree } = rowsFor([
      entryRow('Waiting', held),
      entryRow('Gone', { ...held, result_status: 'absent', is_scored: true }),
      entryRow('Pulled', { ...held, check_in_status: 'pulled' }),
      entryRow('Free', {}),
    ]);
    expect(
      heldClassEntries('class-1', tree).map(({ dogName, holdsClassOpen, markedAbsent }) => [
        dogName,
        holdsClassOpen,
        markedAbsent,
      ])
    ).toEqual(
      expect.arrayContaining([
        ['Waiting', true, false],
        ['Gone', false, true],
        ['Pulled', false, false],
      ])
    );
    expect(heldClassEntries('class-1', tree)).toHaveLength(3);
  });

  it.each(['moved', 'not_accepted'])('counts a %s entry as filtered, not held', status => {
    const { tree, rows } = rowsFor([entryRow('Gone', { entry_status: status })]);
    expect(rows).toEqual([]);
    expect(filteredEntryCount('class-1', tree)).toBe(1);
    expect(heldClassEntries('class-1', tree)).toHaveLength(0);
  });

  it.each(['withdrawn', 'scratched', 'absent'])(
    'does not count a listed %s entry as filtered',
    status => {
      const { tree, rows } = rowsFor([entryRow('Listed', { entry_status: status })]);
      expect(rows).toHaveLength(1);
      expect(filteredEntryCount('class-1', tree)).toBe(0);
    }
  );

  it('counts no filtered entries for a genuinely empty class', () => {
    const { tree } = rowsFor([]);
    expect(filteredEntryCount('class-1', tree)).toBe(0);
  });

  it('returns nothing for a class the tree does not hold', () => {
    const { tree } = rowsFor([]);
    expect(classEntriesForClass('nope', tree)).toEqual([]);
    expect(hiddenEntryCount('nope', tree)).toBe(0);
  });
});

describe('a score on a dog pulled or withdrawn while the judge scored it (MYK9-2010)', () => {
  const flag = (fields: Record<string, unknown>) =>
    rowsFor([entryRow('e-1', fields)]).rows[0]?.scoredAfterRemoval ?? null;

  it('flags a pulled dog that holds a score, with the score', () => {
    expect(flag({ check_in_status: 'pulled', is_scored: true, result_status: 'qualified' })).toBe(
      'Scored after being pulled: Q. Placement held.'
    );
  });

  it('flags a withdrawn dog that holds a score', () => {
    expect(flag({ entry_status: 'withdrawn', is_scored: true, result_status: 'qualified' })).toBe(
      'Withdrawn, and holds a score: Q. Placement held.'
    );
  });

  it('does not flag a pulled dog with no score, or a scored dog nobody pulled', () => {
    expect(flag({ check_in_status: 'pulled' })).toBeNull();
    expect(
      flag({ check_in_status: 'completed', is_scored: true, result_status: 'qualified' })
    ).toBe(null);
  });
});
