import { describe, expect, it } from 'vitest';
import type { ClassInfo } from '../../classInfo';
import { shortDogNames } from '../dogNames';
import { buildSchedule, defaultDayIndex, searchClasses } from '../scheduleModel';
import { scheduleFixture } from './scheduleFixture';

describe('buildSchedule (MYK9-3463)', () => {
  const days = buildSchedule(scheduleFixture());

  it('splits two days into their two trials each', () => {
    expect(days.map(d => [d.label, d.classCount, d.trials.map(t => t.label)])).toEqual([
      ['Sat, Dec 26', 8, ['Trial 1', 'Trial 2']],
      ['Sun, Dec 27', 8, ['Trial 1', 'Trial 2']],
    ]);
  });

  it('groups by element in program order, Novice before Master', () => {
    const [first] = days[0]!.trials;
    expect(first!.elements.map(e => [e.element, e.classes.map(c => c.level)])).toEqual([
      ['Container', ['Novice', 'Master']],
      ['Interior', ['Novice', 'Master']],
    ]);
  });

  it("names a judge once on the element, and on the class only where an element's differ", () => {
    const { judges } = days[0]!.trials[0]!;
    expect(judges.elementLines.get('Container')).toBe('Judge Pat Donovan, all Container classes');
    expect(judges.elementLines.has('Interior')).toBe(false);
    expect(judges.classes.get('d0t0-Interior-Master')).toEqual({
      text: 'Judge Pat Donovan',
      onRow: true,
    });
  });

  it('places judges from the whole trial even when only some classes are shown', () => {
    const all = scheduleFixture();
    const mine = all.filter(c => c.id === 'd0t0-Interior-Master');
    const { judges } = buildSchedule(mine, all)[0]!.trials[0]!;
    expect(judges.trialLine).toBeNull();
    expect(judges.classes.get('d0t0-Interior-Master')?.onRow).toBe(true);
  });

  it('gives an element a ring only when all its classes have the same one', () => {
    const [container, interior] = days[0]!.trials[0]!.elements;
    expect(container!.ring).toBe('1');
    expect(interior!.ring).toBeNull();
  });

  it('keeps a class with no trial date, after the dated days', () => {
    const [undated] = scheduleFixture() as [ClassInfo];
    const built = buildSchedule([...scheduleFixture(), { ...undated, id: 'x', trialDate: '' }]);
    expect(built.at(-1)).toMatchObject({ date: '', label: 'Date to be announced' });
  });
});

describe('defaultDayIndex', () => {
  const days = buildSchedule(scheduleFixture());

  it.each([
    ['2026-12-20', 0],
    ['2026-12-26', 0],
    ['2026-12-27', 1],
    ['2027-01-05', 1],
  ])('on %s opens day %i', (today, index) => {
    expect(defaultDayIndex(days, today)).toBe(index);
  });
});

describe('searchClasses', () => {
  const classes = scheduleFixture();

  it('finds a class on every day and trial by element and level', () => {
    expect(searchClasses(classes, 'interior master').map(c => c.id)).toEqual([
      'd0t0-Interior-Master',
      'd0t1-Interior-Master',
      'd1t0-Interior-Master',
      'd1t1-Interior-Master',
    ]);
  });

  it('finds classes by judge', () => {
    expect(searchClasses(classes, 'lynn')).toHaveLength(4);
  });
});

describe('shortDogNames', () => {
  it('shows three names and counts the rest', () => {
    expect(shortDogNames(['Aspen', 'Birch', 'Blaze', 'Boone', 'Briar'])).toEqual([
      'Aspen',
      'Birch',
      'Blaze',
      '+2',
    ]);
    expect(shortDogNames(['Willow'])).toEqual(['Willow']);
  });
});
