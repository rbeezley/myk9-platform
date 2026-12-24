import { describe, expect, it } from 'vitest';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import type { EntryClass, MyEntry } from './my-entries-types';
import { EntryStatus } from '@/types/show-registration-types';
import { groupEntriesByShow } from './groupEntriesByShow';
import { buildTodayPanel } from './myShowsToday';

function dogRow(
  dogId: string,
  dogName: string,
  classes: EntryClass[],
  extra: Partial<MyEntry> = {}
) {
  return makeRow({
    id: `e-${dogId}`,
    registrationId: `r-${dogId}`,
    dogId,
    dogName,
    classes,
    ...extra,
  });
}

function cls(
  id: string,
  name: string,
  startTime: string | undefined,
  extra: Partial<EntryClass> = {}
) {
  return makeClass({ id, classId: id, name, startTime, trialDate: day('2026-10-24'), ...extra });
}

function build(rows: MyEntry[], now: Date = NOW) {
  return buildTodayPanel(groupEntriesByShow(toOrders(rows)), now);
}

const summary = (runs: Array<{ dogName: string; className: string }>) =>
  runs.map(run => `${run.dogName}: ${run.className}`);

describe('buildTodayPanel (MYK9-3294)', () => {
  it('puts the soonest timed class next and the rest of the day after it, across dogs', () => {
    const model = build([
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM')]),
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM'),
        cls('h2', 'Interior 2', '1:30 PM'),
      ]),
    ]);
    expect(model.shows.map(show => show.showName)).toEqual(['Heartland Scent Work Classic']);
    expect(model.next && summary([model.next])).toEqual(['Hazel: Container 1']);
    expect(summary(model.later)).toEqual(['Bear: Interior 1', 'Hazel: Interior 2']);
    expect([model.next, ...model.later].map(run => run?.startTime)).toEqual([
      '9:15 AM',
      '10:40 AM',
      '1:30 PM',
    ]);
    expect(model.untimed).toEqual([]);
    expect(model.dayLabel).toBe('Sat, Oct 24');
  });

  it('puts a run being called first, ahead of an earlier class and with no posted time', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [cls('h1', 'Container 1', '9:15 AM')]),
      dogRow('bear', 'Bear', [
        cls('b1', 'Interior 1', undefined, { checkInStatus: 'come-to-gate' }),
      ]),
    ]);
    expect(model.next && summary([model.next])).toEqual(['Bear: Interior 1']);
    expect(summary(model.calls)).toEqual(['Bear: Interior 1']);
    expect(summary(model.later)).toEqual(['Hazel: Container 1']);
    expect(model.untimed).toEqual([]);
  });

  it('gives every dog called at once its own call, and lists none of them again below', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [cls('h1', 'Container 1', '9:15 AM', { checkInStatus: 'at-gate' })]),
      dogRow('bear', 'Bear', [
        cls('b1', 'Interior 1', undefined, { checkInStatus: 'come-to-gate' }),
        cls('b2', 'Exterior 1', '1:00 PM'),
      ]),
    ]);
    expect(summary(model.calls)).toEqual(['Hazel: Container 1', 'Bear: Interior 1']);
    expect(summary(model.later)).toEqual(['Bear: Exterior 1']);
    expect(model.untimed).toEqual([]);
  });

  it('has no calls on a day where nobody is called', () => {
    const model = build([dogRow('hazel', 'Hazel', [cls('h1', 'Container 1', '9:15 AM')])]);
    expect(model.calls).toEqual([]);
  });

  it('carries only posted facts: ring, armband, running order', () => {
    const model = build([
      dogRow(
        'hazel',
        'Hazel',
        [cls('h1', 'Container 1', '9:15 AM', { ring: 'Ring 2', runOrder: 7 })],
        { armband: '214' }
      ),
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM', { runOrder: 0 })]),
    ]);
    expect(model.next).toMatchObject({ ring: 'Ring 2', armband: '214', runOrder: 7 });
    expect(model.later[0]).toMatchObject({
      ring: undefined,
      armband: undefined,
      runOrder: undefined,
    });
  });

  it('lets the posted running order decide between two dogs in one class, whatever their armbands', () => {
    const model = build([
      dogRow(
        'ace',
        'Ace',
        [cls('a1', 'Interior 1', '9:00 AM', { classId: 'int-1', runOrder: 9 })],
        {
          armband: '100',
        }
      ),
      dogRow(
        'zed',
        'Zed',
        [cls('z1', 'Interior 1', '9:00 AM', { classId: 'int-1', runOrder: 3 })],
        {
          armband: '200',
        }
      ),
    ]);
    expect(model.next && summary([model.next])).toEqual(['Zed: Interior 1']);
    expect(summary(model.later)).toEqual(['Ace: Interior 1']);
  });

  it('puts a dog with no posted running order after one with an order in the same class', () => {
    const model = build([
      dogRow('ace', 'Ace', [cls('a1', 'Interior 1', '9:00 AM', { classId: 'int-1' })], {
        armband: '100',
      }),
      dogRow(
        'zed',
        'Zed',
        [cls('z1', 'Interior 1', '9:00 AM', { classId: 'int-1', runOrder: 4 })],
        {
          armband: '200',
        }
      ),
    ]);
    expect(model.next && summary([model.next])).toEqual(['Zed: Interior 1']);
  });

  it('never gives a class with no posted time a place in the day', () => {
    const model = build([
      dogRow('willow', 'Willow', [cls('w1', 'Exterior 1', undefined)]),
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM')]),
    ]);
    expect(model.next && summary([model.next])).toEqual(['Bear: Interior 1']);
    expect(model.later).toEqual([]);
    expect(summary(model.untimed)).toEqual(['Willow: Exterior 1']);
  });

  it('has no next run when no class left today has a posted time', () => {
    const model = build([dogRow('willow', 'Willow', [cls('w1', 'Exterior 1', undefined)])]);
    expect(model.shows).toHaveLength(1);
    expect(model.next).toBeNull();
    expect(summary(model.untimed)).toEqual(['Willow: Exterior 1']);
  });

  it('lists each finished class under Finished today instead of as a run', () => {
    const scored = { isScored: true, resultStatus: 'qualified' as const };
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM', scored),
        cls('h2', 'Interior 2', '1:30 PM'),
      ]),
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM', scored)]),
    ]);
    expect(model.next && summary([model.next])).toEqual(['Hazel: Interior 2']);
    expect(model.later).toEqual([]);
    expect(model.shows[0]?.finished.map(run => `${run.dogName}: ${run.className}`)).toEqual([
      'Bear: Interior 1',
      'Hazel: Container 1',
    ]);
  });

  it('leaves out a pending entry and a class pulled at the gate', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM', { entryStatus: EntryStatus.PENDING }),
        cls('h2', 'Interior 2', '11:00 AM', { checkInStatus: 'pulled' }),
        cls('h3', 'Exterior 3', '1:30 PM'),
      ]),
      dogRow('bear', 'Bear', [cls('b1', 'Interior 1', '10:40 AM', { checkInStatus: 'pulled' })]),
    ]);
    expect(model.next && summary([model.next])).toEqual(['Hazel: Exterior 3']);
    expect(model.later).toEqual([]);
    expect(model.untimed).toEqual([]);
    // A dog whose only class today was pulled is neither running nor "finished".
    expect(model.shows[0]?.finished).toEqual([]);
  });

  it('names the trial when one dog runs a same-named class in two trials', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container Novice A', '9:15 AM', {
          trialName: 'Saturday Trial 1',
          trialNumber: 'Saturday Trial 1',
        }),
        cls('h2', 'Container Novice A', '1:30 PM', {
          trialName: 'Saturday Trial 2',
          trialNumber: 'Saturday Trial 2',
        }),
        cls('h3', 'Interior Novice A', '3:00 PM', {
          trialName: 'Saturday Trial 2',
          trialNumber: 'Saturday Trial 2',
        }),
      ]),
    ]);
    expect(summary([model.next!, ...model.later])).toEqual([
      'Hazel: Container Novice A · Saturday Trial 1',
      'Hazel: Container Novice A · Saturday Trial 2',
      'Hazel: Interior Novice A',
    ]);
  });

  it('tells same-named trials apart by number, then by posted time', () => {
    const numbered = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container Novice A', '9:15 AM', { trialName: 'Saturday', trialNumber: '1' }),
        cls('h2', 'Container Novice A', '1:30 PM', { trialName: 'Saturday', trialNumber: '2' }),
      ]),
    ]);
    expect(summary([numbered.next!, ...numbered.later])).toEqual([
      'Hazel: Container Novice A · Saturday (1)',
      'Hazel: Container Novice A · Saturday (2)',
    ]);
    const duplicate = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container Novice A', '9:15 AM', { trialName: 'Saturday', trialNumber: '1' }),
        cls('h2', 'Container Novice A', '1:30 PM', { trialName: 'Saturday', trialNumber: '1' }),
      ]),
    ]);
    expect(summary([duplicate.next!, ...duplicate.later])).toEqual([
      'Hazel: Container Novice A · at 9:15 AM',
      'Hazel: Container Novice A · at 1:30 PM',
    ]);
  });

  it('falls back to the raw trial number when the name already contains it', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container Novice A', undefined, {
          trialName: 'Saturday 12/12',
          trialNumber: '1',
        }),
        cls('h2', 'Container Novice A', undefined, {
          trialName: 'Saturday 12/12',
          trialNumber: '2',
        }),
      ]),
    ]);
    expect(summary(model.untimed)).toEqual([
      'Hazel: Container Novice A · #1',
      'Hazel: Container Novice A · #2',
    ]);
  });

  it('is empty on a day with nothing entered', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('x', 'Interior 1', '9:00 AM', { trialDate: day('2026-10-25') }),
      ]),
    ]);
    expect(model.shows).toEqual([]);
    expect(model.next).toBeNull();
  });

  it("reckons today in the trial's zone: a device already past that day still sees the panel", () => {
    // 04:30 UTC on 25 Oct is 23:30 on 24 Oct in Chicago: still the trial day there.
    const lateInChicago = new Date('2026-10-25T04:30:00Z');
    const model = build(
      [dogRow('hazel', 'Hazel', [cls('h1', 'Container 1', '9:15 AM')])],
      lateInChicago
    );
    expect(model.shows).toHaveLength(1);
  });

  it("carries each dog's day check-in from the same rules as its card", () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM', { checkInStatus: 'checked-in' }),
        cls('h2', 'Interior 2', '1:30 PM'),
      ]),
    ]);
    const [hazel] = model.shows[0]?.dogs ?? [];
    expect(hazel?.targets.map(c => c.id)).toEqual(['h2']);
    expect(hazel?.label).toBe('Check in Hazel for 1 class today');
    expect(hazel?.confirmation).toBe('Checked in for 1 of 2 today');
    expect(hazel?.allCheckedIn).toBe(false);
    expect([model.next?.rowKind, model.later[0]?.rowKind]).toEqual([
      'checked-in',
      'check-in-available',
    ]);
    expect(model.later[0]?.dogKey).toBe(hazel?.key);
    expect([...model.dayCheckInKeys]).toEqual([`${model.shows[0]?.showId}:hazel`]);
  });

  it('marks a dog checked in for every class today as done', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM', { checkInStatus: 'checked-in' }),
        cls('h2', 'Interior 2', '1:30 PM', { checkInStatus: 'checked-in' }),
      ]),
    ]);
    const [hazel] = model.shows[0]?.dogs ?? [];
    expect(hazel?.targets).toEqual([]);
    expect(hazel?.allCheckedIn).toBe(true);
  });

  it('counts the exhibitor’s own classes on each later day of the show, with the earliest posted start', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM'),
        cls('h2', 'Interior 2', '1:30 PM', { trialDate: day('2026-10-25') }),
        cls('h3', 'Exterior 2', '8:30 AM', { trialDate: day('2026-10-25') }),
        cls('h4', 'Buried 2', undefined, { trialDate: day('2026-10-26') }),
      ]),
      dogRow('bear', 'Bear', [
        cls('b1', 'Interior 1', '10:00 AM', { trialDate: day('2026-10-25') }),
        cls('b2', 'Container 1', '9:00 AM', {
          trialDate: day('2026-10-25'),
          entryStatus: EntryStatus.CANCELLED,
        }),
      ]),
    ]);
    expect(model.shows[0]?.laterDays).toEqual([
      { dayLabel: 'Sun, Oct 25', classCount: 3, firstStart: '8:30 AM' },
      { dayLabel: 'Mon, Oct 26', classCount: 1, firstStart: undefined },
    ]);
  });

  it('has no later days on the show’s last day', () => {
    const model = build([dogRow('hazel', 'Hazel', [cls('h1', 'Container 1', '9:15 AM')])]);
    expect(model.shows[0]?.laterDays).toEqual([]);
  });

  it('offers no check-in where self check-in is closed for the class', () => {
    const model = buildTodayPanel(
      groupEntriesByShow(
        toOrders([dogRow('hazel', 'Hazel', [cls('h1', 'Container 1', '9:15 AM')])])
      ),
      NOW,
      { h1: false }
    );
    expect(model.shows[0]?.dogs[0]?.targets).toEqual([]);
    expect(model.next?.rowKind).not.toBe('check-in-available');
  });

  describe('a trial with no timezone (MYK9-1557, MYK9-1655)', () => {
    const zoneless = (now: Date) =>
      build(
        [
          dogRow('hazel', 'Hazel', [
            cls('h1', 'Container 1', '9:15 AM', { trialTimezone: undefined }),
          ]),
        ],
        now
      );

    it('reckons the day in Eastern, so Friday 11 PM Eastern is not yet the trial day', () => {
      // 03:00Z on the 24th: Saturday in UTC, still Friday night in Eastern.
      expect(zoneless(new Date('2026-10-24T03:00:00Z')).shows).toEqual([]);
    });

    it('shows the day once Eastern reaches it', () => {
      expect(zoneless(new Date('2026-10-24T14:00:00Z')).shows).toHaveLength(1);
    });
  });

  describe('two shows today', () => {
    const redbud = {
      showId: 'show-redbud',
      showName: 'Redbud Ridge Winter Trial',
      location: { venue: 'Fairgrounds', city: 'Lawrence', state: 'KS' },
    };

    it('interleaves runs by time when both shows share a zone, and leads with the next run’s show', () => {
      const model = build([
        dogRow('willow', 'Willow', [cls('w1', 'Container 1', '1:00 PM')]),
        dogRow('juni', 'Juni', [cls('j1', 'Buried 1', '11:15 AM')], redbud),
      ]);
      expect(model.next && summary([model.next])).toEqual(['Juni: Buried 1']);
      expect(summary(model.later)).toEqual(['Willow: Container 1']);
      expect(model.shows.map(show => [show.showName, show.place])).toEqual([
        ['Redbud Ridge Winter Trial', 'Lawrence, KS'],
        ['Heartland Scent Work Classic', 'Tulsa, Oklahoma'],
      ]);
    });

    it('orders runs in two zones by their real start, not their clock readings', () => {
      // 11:15 AM Mountain is 12:15 PM Central: before Willow's 1:00 PM Central, after 12:00 PM.
      const model = build([
        dogRow('willow', 'Willow', [
          cls('w1', 'Container 1', '1:00 PM'),
          cls('w2', 'Interior 1', '12:00 PM'),
        ]),
        dogRow(
          'juni',
          'Juni',
          [cls('j1', 'Buried 1', '11:15 AM', { trialTimezone: 'America/Denver' })],
          redbud
        ),
      ]);
      expect(model.next && summary([model.next])).toEqual(['Willow: Interior 1']);
      expect(summary(model.later)).toEqual(['Juni: Buried 1', 'Willow: Container 1']);
    });
  });
});
