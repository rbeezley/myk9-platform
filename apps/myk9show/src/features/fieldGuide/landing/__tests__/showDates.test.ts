import { describe, expect, it } from 'vitest';
import { buildDateBlock } from '../showDates';

describe('buildDateBlock', () => {
  it('prints one month over the day range', () => {
    expect(buildDateBlock(['2027-02-05', '2027-02-06', '2027-02-05'], null, null)).toMatchObject({
      month: 'February',
      days: '5–6',
      ranges: [],
      year: '2027',
      weekdays: 'Friday and Saturday',
      label: 'February 5–6, 2027',
    });
  });

  it('keeps a midnight UTC value on the day that was typed', () => {
    expect(buildDateBlock(['2027-02-05T00:00:00+00:00'], null, null)?.days).toBe('5');
  });

  it('names both months for a run that crosses one', () => {
    const block = buildDateBlock(['2027-02-27', '2027-02-28', '2027-03-01'], null, null);
    expect(block?.ranges).toEqual(['Feb 27 – Mar 1']);
    expect(block?.weekdays).toBe('Saturday to Monday');
  });

  it('never prints two weekends as one long run', () => {
    const block = buildDateBlock(
      ['2027-02-06', '2027-02-07', '2027-02-20', '2027-02-21'],
      null,
      null
    );
    expect(block?.ranges).toEqual(['Feb 6–7', 'Feb 20–21']);
    expect(block?.label).toBe('February 6–7 and February 20–21, 2027');
  });

  it('falls back to the show dates when no trial is dated, and to nothing without them', () => {
    expect(buildDateBlock([null], '2027-02-05', '2027-02-06')?.days).toBe('5–6');
    expect(buildDateBlock([], null, null)).toBeNull();
  });

  it('runs to the show’s real last day when no trial is dated, however long the show', () => {
    const block = buildDateBlock([], '2027-01-01', '2027-02-09');
    expect(block?.ranges).toEqual(['Jan 1 – Feb 9']);
    expect(block?.weekdays).toBe('Friday to Tuesday');
  });
});
