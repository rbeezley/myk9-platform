import { describe, expect, it } from 'vitest';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import type { EntryClass } from './my-entries-types';
import { EntryStatus } from '@/types/show-registration-types';
import { groupEntriesByShow } from './groupEntriesByShow';
import { buildShowTodayCardItems } from './myShowsToday';

function dogRow(dogId: string, dogName: string, classes: EntryClass[]) {
  return makeRow({ id: `e-${dogId}`, registrationId: `r-${dogId}`, dogId, dogName, classes });
}

function cls(
  id: string,
  name: string,
  startTime: string | undefined,
  extra: Partial<EntryClass> = {}
) {
  return makeClass({ id, classId: id, name, startTime, trialDate: day('2026-10-24'), ...extra });
}

function build(rows: ReturnType<typeof dogRow>[]) {
  return buildShowTodayCardItems(groupEntriesByShow(toOrders(rows)), NOW);
}

describe('buildShowTodayCardItems (MYK9-2988)', () => {
  it('names each dog with its next class and time, soonest dog first', () => {
    const [show] = build([
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM')]),
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM'),
        cls('h2', 'Interior 2', '1:30 PM'),
      ]),
    ]);
    expect(show?.showName).toBe('Heartland Scent Work Classic');
    expect(show?.dogs.map(d => [d.dogName, d.nextClassName, d.nextClassTime])).toEqual([
      ['Hazel', 'Container 1', '9:15 AM'],
      ['Bear', 'Interior 1', '10:40 AM'],
    ]);
  });

  it("carries the next class's posted ring, and null when none is posted (MYK9-3294)", () => {
    const [show] = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM', { ring: 'Ring 2' }),
        cls('h2', 'Interior 2', '1:30 PM', { ring: 'Gym' }),
      ]),
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM')]),
    ]);
    expect(show?.dogs.map(d => [d.dogName, d.nextClassRing])).toEqual([
      ['Hazel', 'Ring 2'],
      ['Bear', null],
    ]);
  });

  it('keeps a missing time null and sorts it after timed dogs', () => {
    const [show] = build([
      dogRow('willow', 'Willow', [cls('w1', 'Exterior 1', undefined)]),
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM')]),
    ]);
    expect(show?.dogs.map(d => [d.dogName, d.nextClassTime])).toEqual([
      ['Bear', '10:40 AM'],
      ['Willow', null],
    ]);
  });

  it('ignores classes on other days and shows with nothing today', () => {
    expect(
      build([
        dogRow('hazel', 'Hazel', [
          makeClass({ id: 'x', classId: 'x', trialDate: day('2026-10-25'), startTime: '9:00 AM' }),
        ]),
      ])
    ).toEqual([]);
  });

  it('a dog with a scored class today moves on to its next class, and is "all done" when none is left', () => {
    const scored = { isScored: true, resultStatus: 'qualified' as const };
    const [show] = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM', scored),
        cls('h2', 'Interior 2', '1:30 PM'),
      ]),
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM', scored)]),
    ]);
    expect(show?.dogs.map(d => [d.dogName, d.nextClassName, d.allDone])).toEqual([
      ['Hazel', 'Interior 2', false],
      ['Bear', null, true],
    ]);
  });

  it('leaves out a pending entry and a class pulled at the gate, so a later valid class leads', () => {
    const [show] = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM', { entryStatus: EntryStatus.PENDING }),
        cls('h2', 'Interior 2', '11:00 AM', { checkInStatus: 'pulled' }),
        cls('h3', 'Exterior 3', '1:30 PM'),
      ]),
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM', { checkInStatus: 'pulled' })]),
    ]);
    expect(show?.dogs.map(d => [d.dogName, d.nextClassName, d.allDone])).toEqual([
      ['Hazel', 'Exterior 3', false],
    ]);
  });

  it("reckons today in the trial's zone: a device already past that day's date still sees the card", () => {
    // 04:30 UTC on 25 Oct is 23:30 on 24 Oct in Chicago: still the trial day there.
    const lateInChicago = new Date('2026-10-25T04:30:00Z');
    const groups = groupEntriesByShow(
      toOrders([dogRow('hazel', 'Hazel', [cls('h1', 'Container 1', '9:15 AM')])])
    );
    expect(buildShowTodayCardItems(groups, lateInChicago)).toHaveLength(1);
  });
});
