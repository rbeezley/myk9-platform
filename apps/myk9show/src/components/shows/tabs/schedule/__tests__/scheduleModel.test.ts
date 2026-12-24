import { describe, expect, it } from 'vitest';
import type { ClassInfo } from '../../classInfo';
import { shortDogNames } from '../dogNames';
import { scheduleNames } from '../scheduleNames';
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

describe('search covers what a row says (MYK9-3463)', () => {
  const [base] = scheduleFixture() as [ClassInfo];
  const cls: ClassInfo = {
    ...base,
    name: 'Interior Master Preliminary',
    className: 'Interior Master Preliminary',
    judgeName: '',
    status: 'Completed',
    time: '9:00 AM',
    userHasEntry: true,
    trialName: 'Saturday',
    trialNumber: '1',
  };

  it.each([
    'completed',
    '9:00 AM',
    'TBD',
    'to be announced',
    'preliminary',
    'saturday',
    '4 entries',
    'my entry',
    'judge to be announced',
    'no judge yet',
  ])('finds a class by "%s"', query => {
    expect(searchClasses([cls], query)).toHaveLength(1);
  });
});

describe('search finds the unset judge words only where no judge is set', () => {
  const [base] = scheduleFixture() as [ClassInfo];
  const words = ['TBD', 'no judge yet', 'to be announced'];

  it.each(['', 'TBD'])('finds a judge stored as "%s"', judgeName => {
    for (const query of words) {
      expect(searchClasses([{ ...base, judgeName }], query)).toHaveLength(1);
    }
  });

  it.each(words)('leaves out an assigned class for "%s"', query => {
    expect(searchClasses([{ ...base, judgeName: 'Pat Donovan' }], query)).toEqual([]);
  });
});

describe('search matches the words as the row shows them', () => {
  const [base] = scheduleFixture() as [ClassInfo];

  it.each(['judge pat donovan', '1 entry'])('finds a class by "%s"', query => {
    expect(searchClasses([{ ...base, entryCount: 1 }], query)).toHaveLength(1);
  });
});

describe('a UKC trial (MYK9-825)', () => {
  const [base] = scheduleFixture() as [ClassInfo];
  const ukc = () => 'UKC' as const;
  const classes = ['Master B', 'Superior A', 'Master A'].map(step => {
    const [level, section] = step.split(' ') as [string, string];
    return { ...base, id: step, level, section, className: `Interior ${step}` };
  });

  it('keeps every section and puts Superior before Master', () => {
    const [day] = buildSchedule(classes, classes, ukc);
    const names = scheduleNames(classes, ukc);
    expect(day!.trials[0]!.elements[0]!.classes.map(c => names.level(c))).toEqual([
      'Superior A',
      'Master A',
      'Master B',
    ]);
  });
});

describe('search finds what else is on screen', () => {
  const [base] = scheduleFixture() as [ClassInfo];

  it.each(['willow', 'sat, dec 26'])('finds a class by "%s"', query => {
    const dogs = new Map([[base.id, ['Willow']]]);
    expect(searchClasses([base], query, scheduleNames([base]), dogs)).toHaveLength(1);
  });
});

describe('scheduleNames', () => {
  const [base] = scheduleFixture() as [ClassInfo];

  it('tells apart two classes of one trial that would read the same', () => {
    const plain = { ...base, id: 'a', className: 'Interior Master' };
    const other = { ...base, id: 'b', className: 'Interior Master Preliminary' };
    const names = scheduleNames([plain, other]);
    expect(names.level(other)).toBe('Master Preliminary');
    expect(names.level(plain)).toBe('Master');
  });

  it('tells apart two trials that share a name', () => {
    const one = { ...base, trialId: 't1', trialName: 'Saturday', trialNumber: '1' };
    const two = { ...base, trialId: 't2', trialName: 'Saturday', trialNumber: '2' };
    const names = scheduleNames([one, two]);
    expect(names.trial(one)).not.toBe(names.trial(two));
  });
});
