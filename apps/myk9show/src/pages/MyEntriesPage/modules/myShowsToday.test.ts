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
    expect(model.untimed).toEqual([]);
    expect(model.dayLabel).toBe('Sat, Oct 24');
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

  it('names a dog that has finished for the day instead of listing a run for it', () => {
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
    expect(model.shows[0]?.finishedDogNames).toEqual(['Bear']);
  });

  it('leaves out a pending entry and a class pulled at the gate', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        cls('h1', 'Container 1', '9:15 AM', { entryStatus: EntryStatus.PENDING }),
        cls('h2', 'Interior 2', '11:00 AM', { checkInStatus: 'pulled' }),
        cls('h3', 'Exterior 3', '1:30 PM'),
      ]),
    ]);
    expect(model.next && summary([model.next])).toEqual(['Hazel: Exterior 3']);
    expect(model.later).toEqual([]);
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

    it('keeps each show’s block when the shows are in different zones', () => {
      const model = build([
        dogRow('willow', 'Willow', [cls('w1', 'Container 1', '1:00 PM')]),
        dogRow(
          'juni',
          'Juni',
          [cls('j1', 'Buried 1', '11:15 AM', { trialTimezone: 'America/Denver' })],
          redbud
        ),
      ]);
      expect(model.next && summary([model.next])).toEqual(['Willow: Container 1']);
      expect(summary(model.later)).toEqual(['Juni: Buried 1']);
    });
  });
});
