import { describe, it, expect } from 'vitest';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { classRowActions } from './classRowActions';
import { groupEntriesByOrder } from './groupEntriesByOrder';
import { groupEntriesByShow, indexOrdersById } from './groupEntriesByShow';
import type { MyShowClass } from './groupEntriesByShow';
import type { EntryClass, MyEntry } from './my-entries-types';
import { withFixtureKind } from '@/test/fixtures/entryClassKind';

const SATURDAY = new Date('2026-10-24T00:00:00');
const SUNDAY = new Date('2026-10-25T00:00:00');
const PACIFIC = 'America/Los_Angeles';
/** 9am Saturday in Los Angeles. */
const SATURDAY_MORNING = new Date('2026-10-24T16:00:00Z');

function makeClass(overrides: Partial<EntryClass> = {}): EntryClass {
  return withFixtureKind({
    id: 'c1',
    entryStatus: EntryStatus.ACCEPTED,
    classId: 'class-1',
    name: 'Container Search',
    number: '101',
    fee: 25,
    status: 'entered',
    trialDate: SATURDAY,
    trialNumber: '1',
    trialTimezone: PACIFIC,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'online',
    ...overrides,
  });
}

function makeRow(classes: EntryClass[], overrides: Partial<MyEntry> = {}): MyEntry {
  return {
    id: 'e1',
    registrationId: 'r1',
    showId: 's1',
    showName: 'Heartland Classic',
    showDate: SATURDAY,
    showEndDate: SUNDAY,
    location: { venue: 'Expo Hall', city: 'Portland', state: 'OR' },
    dogName: 'Rex',
    dogId: 'd1',
    armband: '10',
    classes,
    dogs: [],
    totalFee: 25,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    submittedAt: new Date('2026-09-01'),
    lastUpdated: new Date('2026-09-02'),
    ...overrides,
  };
}

function build(rows: MyEntry[], now = SATURDAY_MORNING) {
  const [showGroup] = groupEntriesByShow(groupEntriesByOrder(rows, now));
  return { group: showGroup, dog: showGroup.dogs[0], ordersById: indexOrdersById(showGroup) };
}

/** The Friday before the class's Saturday trial. */
const DAY_BEFORE = new Date('2026-10-23T16:00:00Z');

function actionsFor(
  cls: Partial<EntryClass> = {},
  options: { order?: Partial<MyEntry>; now?: Date; showId?: string; isPastShow?: boolean } = {}
) {
  const now = options.now ?? DAY_BEFORE;
  const { group, dog, ordersById } = build([makeRow([makeClass(cls)], options.order)], now);
  const row = dog.classes[0] as MyShowClass;
  const { display, ...offered } = classRowActions({
    cls: row,
    order: ordersById[row.orderId],
    showId: options.showId ?? group.showId,
    context: { now, ordersById, isPastShow: options.isPastShow ?? false },
  });
  return {
    kind: display.kind,
    offered: Object.entries(offered)
      .filter(([, on]) => on)
      .map(([name]) => name),
  };
}

describe('classRowActions', () => {
  it.each([
    ['accepted, ahead of the trial day', {}, ['leave', 'changeClass', 'requirements']],
    ['pending review', { entryStatus: EntryStatus.PENDING }, ['leave', 'requirements']],
    [
      'an open wait-list offer',
      { isOpenWaitlistOffer: true, entryStatus: EntryStatus.PENDING },
      ['requirements'],
    ],
    ['withdrawn', { entryStatus: EntryStatus.CANCELLED }, ['requirements']],
    ['scored', { isScored: true }, ['requirements']],
  ] as const)('%s', (_name, cls, expected) => {
    expect(actionsFor(cls).offered).toEqual(expected);
  });

  it('offers check-in on the trial day, with the other accepted-entry actions', () => {
    expect(actionsFor({}, { now: SATURDAY_MORNING })).toEqual({
      kind: 'check-in-available',
      offered: ['checkIn', 'leave', 'changeClass', 'requirements'],
    });
  });

  // A dog already called has a check-in state, so there is no second check-in to
  // offer and no class change; the leave dialog still decides what it can do.
  it.each(['checked-in', 'come-to-gate', 'at-gate'] as const)(
    'once %s: change check-in and leave, no new check-in or class change',
    checkInStatus => {
      expect(actionsFor({ checkInStatus }, { now: SATURDAY_MORNING }).offered).toEqual([
        'changeCheckIn',
        'leave',
        'requirements',
      ]);
    }
  );

  it('offers nothing but requirements while the dog is in the ring', () => {
    expect(actionsFor({ checkInStatus: 'in-ring' }, { now: SATURDAY_MORNING }).offered).toEqual([
      'requirements',
    ]);
  });

  it.each([
    ['the show is past', { isPastShow: true }],
    ['the secretary closed the show out', { order: { isShowClosedOut: true } }],
    ['the show has not replicated', { showId: '' }],
  ])('withdraws leave and class change when %s', (_name, options) => {
    expect(actionsFor({}, options).offered).toEqual(['requirements']);
  });

  it('keeps leave but not class change once the show stops changes after close', () => {
    expect(
      actionsFor(
        {},
        {
          order: {
            allowClassChangesAfterClose: false,
            entryCloseDate: new Date('2026-10-01T00:00:00'),
          },
        }
      ).offered
    ).toEqual(['leave', 'requirements']);
  });

  it('offers no requirements for a class it cannot identify', () => {
    expect(actionsFor({ unresolved: true }).offered).toEqual([]);
  });
});
