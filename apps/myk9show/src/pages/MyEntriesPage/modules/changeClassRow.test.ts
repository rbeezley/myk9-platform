import { describe, it, expect } from 'vitest';
import { EntryStatus } from '@/types/show-registration-types';
import {
  canChangeClass,
  classChangesClosedByShow,
  declinedClassChangeReason,
  listChangeClassOptions,
  type ChangeClassRowContext,
} from './changeClassRow';

const OPEN: ChangeClassRowContext = {
  kind: 'opens-later',
  isPastShow: false,
  isShowClosedOut: false,
  unresolved: false,
  hasShowId: true,
  entryStatus: EntryStatus.ACCEPTED,
};

describe('canChangeClass', () => {
  it('is offered to an accepted entry that has not been to the ring', () => {
    expect(canChangeClass(OPEN)).toBe(true);
  });

  it.each([
    ['a pending entry', { entryStatus: EntryStatus.PENDING }],
    ['a waiting request', { entryStatus: EntryStatus.MOVE_UP_REQUESTED }],
    ['a checked-in dog', { kind: 'checked-in' as const }],
    ['a dog in the ring', { kind: 'in-ring' as const }],
    ['a scored row', { kind: 'result' as const }],
    ['a past show', { isPastShow: true }],
    ['a closed-out show', { isShowClosedOut: true }],
    ['an unresolved class', { unresolved: true }],
    ['a missing show', { hasShowId: false }],
  ])('is not offered for %s', (_name, change) => {
    expect(canChangeClass({ ...OPEN, ...change })).toBe(false);
  });

  it('is hidden when entries have closed and the show does not allow changes after close', () => {
    expect(canChangeClass({ ...OPEN, closedByShowSwitch: true })).toBe(false);
  });
});

describe('classChangesClosedByShow', () => {
  const order = (allow: boolean | undefined) => ({
    entryCloseDate: new Date(2026, 0, 10),
    allowClassChangesAfterClose: allow,
    classes: [
      { trialTimezone: 'America/New_York', trialNumber: 1, trialDate: new Date(2026, 0, 17) },
    ] as never,
  });
  const afterClose = new Date('2026-01-12T17:00:00Z');
  const closeDay = new Date('2026-01-10T17:00:00Z');

  it('is true only when the switch is off AND the close day is behind us', () => {
    expect(classChangesClosedByShow(order(false), afterClose)).toBe(true);
    expect(classChangesClosedByShow(order(false), closeDay)).toBe(false);
  });

  it('reads an on or unknown switch as allowed', () => {
    expect(classChangesClosedByShow(order(true), afterClose)).toBe(false);
    expect(classChangesClosedByShow(order(undefined), afterClose)).toBe(false);
    expect(classChangesClosedByShow(undefined, afterClose)).toBe(false);
  });
});

describe('declinedClassChangeReason', () => {
  it('reads the reason the secretary left', () => {
    expect(declinedClassChangeReason(EntryStatus.ACCEPTED, 'Move-up denied: Too late')).toBe(
      'Too late'
    );
    expect(declinedClassChangeReason(EntryStatus.ACCEPTED, 'Move-up request denied')).toBe('');
  });

  it('is null for any other row', () => {
    expect(declinedClassChangeReason(EntryStatus.ACCEPTED, 'Move-up denied: x')).toBe('x');
    expect(
      declinedClassChangeReason(EntryStatus.MOVE_UP_REQUESTED, 'Move-up denied: x')
    ).toBeNull();
    expect(declinedClassChangeReason(EntryStatus.ACCEPTED, 'Bring a crate')).toBeNull();
    expect(declinedClassChangeReason(EntryStatus.ACCEPTED, undefined)).toBeNull();
  });
});

describe('listChangeClassOptions', () => {
  const base = { status: 'upcoming', hasStarted: false, trialName: 'Trial 1', isFull: false };
  const classes = [
    { ...base, classId: 'a', className: 'A' },
    { ...base, classId: 'b', className: 'B' },
    { ...base, classId: 'c', className: 'C', isFull: true },
    { ...base, classId: 'd', className: 'D', hasStarted: true },
    { ...base, classId: 'e', className: 'E', status: 'cancelled' },
    { ...base, classId: 'f', className: 'F' },
  ] as unknown as Parameters<typeof listChangeClassOptions>[0]['classes'];

  it('drops the current class, the dog’s other classes and closed classes; marks full ones', () => {
    const options = listChangeClassOptions({
      classes,
      currentClassId: 'a',
      dogClassIds: new Set(['a', 'f']),
    });
    expect(options.map(o => [o.classId, o.state])).toEqual([
      ['b', 'open'],
      ['c', 'full'],
    ]);
  });

  // MYK9-3355 (Codex round 2): a class change keeps the entry's show spot, so a show at its total
  // entry limit leaves an open class open; the class or its judge's day still closes it.
  it('keeps a class open when only the show is at its total', () => {
    const atShowTotal = [
      { ...base, classId: 'a', className: 'A' },
      { ...base, classId: 'b', className: 'B', isFull: true, classOrJudgeDayFull: false },
      { ...base, classId: 'c', className: 'C', isFull: true, classOrJudgeDayFull: true },
    ] as unknown as Parameters<typeof listChangeClassOptions>[0]['classes'];
    const options = listChangeClassOptions({
      classes: atShowTotal,
      currentClassId: 'a',
      dogClassIds: new Set(['a']),
    });
    expect(options.map(o => [o.classId, o.state])).toEqual([
      ['b', 'open'],
      ['c', 'full'],
    ]);
  });

  // MYK9-3672: a move inside a full trial keeps its trial spot; a move into another full trial
  // needs one.
  it('closes a full trial to other trials, not to its own entries', () => {
    const open = { ...base, isFull: true, classOrJudgeDayFull: false };
    const atTrialLimit = [
      { ...open, classId: 'a', className: 'A', trialId: 't1', trialRemaining: 0 },
      { ...open, classId: 'b', className: 'B', trialId: 't1', trialRemaining: 0 },
      { ...open, classId: 'c', className: 'C', trialId: 't2', trialRemaining: 0 },
    ] as unknown as Parameters<typeof listChangeClassOptions>[0]['classes'];
    const options = listChangeClassOptions({
      classes: atTrialLimit,
      currentClassId: 'a',
      dogClassIds: new Set(['a']),
    });
    expect(options.map(o => [o.classId, o.state])).toEqual([
      ['b', 'open'],
      ['c', 'full'],
    ]);
  });
});

describe('classChangesClosedByShow with a stored close time (MYK9-2688)', () => {
  // 5:00 PM close in Chicago (CDT) on 2026-09-01: 22:00Z. The order holds only a later
  // trial in another zone; the show's window zone still decides.
  const order = {
    entryCloseDate: new Date(2026, 8, 1),
    entryCloseTime: '17:00',
    entryWindowTimezone: 'America/Chicago',
    allowClassChangesAfterClose: false,
  };

  it('offers Change class at 4:59 PM and withdraws it at 5:01 PM', () => {
    expect(classChangesClosedByShow(order, new Date('2026-09-01T21:59:00Z'))).toBe(false);
    expect(classChangesClosedByShow(order, new Date('2026-09-01T22:01:00Z'))).toBe(true);
  });
});
