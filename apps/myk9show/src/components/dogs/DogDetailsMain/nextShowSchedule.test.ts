import { describe, expect, it } from 'vitest';
import { describeSchedule } from './nextShowSchedule';

const on = (date: string | null, className = 'Container') => ({ date, className });

describe('describeSchedule', () => {
  it('lists the classes alone for a one-day show', () => {
    expect(describeSchedule([on('2099-12-23'), on('2099-12-23', 'Interior')])).toEqual([
      'Container, Interior',
    ]);
  });

  it('matches days whose classes arrive in a different order', () => {
    expect(
      describeSchedule([
        on('2099-12-23'),
        on('2099-12-23', 'Interior'),
        on('2099-12-24', 'Interior'),
        on('2099-12-24'),
      ])
    ).toEqual(['Container, Interior, Dec 23 to 24']);
  });

  it('carries a range across a month, in date order', () => {
    expect(describeSchedule([on('2100-01-01'), on('2099-12-31')])).toEqual([
      'Container, Dec 31 to Jan 1',
    ]);
  });

  it('never writes a range over a skipped day', () => {
    expect(describeSchedule([on('2099-12-23'), on('2099-12-27')])).toEqual([
      'Container, Dec 23 and 27',
    ]);
    expect(describeSchedule([on('2099-12-23'), on('2099-12-25'), on('2099-12-27')])).toEqual([
      'Container, Dec 23, 25 and 27',
    ]);
  });

  it('keeps a day apart when it has the same class twice', () => {
    expect(describeSchedule([on('2099-12-23'), on('2099-12-23'), on('2099-12-24')])).toEqual([
      'Dec 23: Container, Container',
      'Dec 24: Container',
    ]);
  });
});
