import { describe, expect, it } from 'vitest';
import {
  clockTextToMinutes,
  dayOfEntryCloseProblem,
  dayOfEntryProblemFromHint,
  showEntryUrl,
} from '../dayOfEntryRule';

const trial = { date: '2027-03-06', plannedStartTime: '9:00 AM' };
const closing = (day: string, time: string) => ({
  entryCloseDate: `${day}T00:00:00+00:00`,
  entryCloseTime: time,
  trials: [trial],
});

describe('clockTextToMinutes', () => {
  it('reads 12-hour and 24-hour text', () => {
    expect(clockTextToMinutes('9:00 AM')).toBe(540);
    expect(clockTextToMinutes('2:30 pm')).toBe(870);
    expect(clockTextToMinutes('12:00 AM')).toBe(0);
    expect(clockTextToMinutes('12:15 PM')).toBe(735);
    expect(clockTextToMinutes('14:30')).toBe(870);
    expect(clockTextToMinutes('07:45:00')).toBe(465);
  });
  it('reads anything else as unknown', () => {
    expect(clockTextToMinutes('after lunch')).toBeNull();
    expect(clockTextToMinutes('25:00')).toBeNull();
    expect(clockTextToMinutes(null)).toBeNull();
  });
});

describe('dayOfEntryCloseProblem', () => {
  it('accepts a close exactly one hour before the start, and any later time that day', () => {
    expect(dayOfEntryCloseProblem(closing('2027-03-06', '08:00'))).toBeUndefined();
    expect(dayOfEntryCloseProblem(closing('2027-03-06', '23:59'))).toBeUndefined();
  });
  it('refuses a close a minute before the one-hour line', () => {
    expect(dayOfEntryCloseProblem(closing('2027-03-06', '07:59'))).toBe('close_too_early');
  });
  it('refuses a close on another day', () => {
    expect(dayOfEntryCloseProblem(closing('2027-03-05', '12:00'))).toBe('close_not_event_day');
    expect(dayOfEntryCloseProblem(closing('2027-03-07', '12:00'))).toBe('close_not_event_day');
  });
  it('judges against the first trial day and its earliest readable start', () => {
    const input = {
      entryCloseDate: '2027-03-06',
      entryCloseTime: '07:30',
      trials: [
        { date: '2027-03-07', plannedStartTime: '6:00 AM' },
        { date: '2027-03-06', plannedStartTime: '9:00 AM' },
        { date: '2027-03-06', plannedStartTime: '8:30 AM' },
      ],
    };
    expect(dayOfEntryCloseProblem(input)).toBeUndefined();
    expect(dayOfEntryCloseProblem({ ...input, entryCloseTime: '07:29' })).toBe('close_too_early');
  });
  it('cannot judge without a close date, a trial or a readable start', () => {
    expect(dayOfEntryCloseProblem({ entryCloseDate: null, trials: [trial] })).toBeUndefined();
    expect(dayOfEntryCloseProblem({ entryCloseDate: '2027-03-06', trials: [] })).toBeUndefined();
    expect(
      dayOfEntryCloseProblem({
        entryCloseDate: '2027-03-06',
        entryCloseTime: '01:00',
        trials: [{ date: '2027-03-06', plannedStartTime: 'after lunch' }],
      })
    ).toBeUndefined();
  });
  it('never asks for a close before midnight when the trial starts within the hour', () => {
    expect(
      dayOfEntryCloseProblem({
        entryCloseDate: '2027-03-06',
        entryCloseTime: '00:00',
        trials: [{ date: '2027-03-06', plannedStartTime: '00:30' }],
      })
    ).toBeUndefined();
  });
});

describe('hints and links', () => {
  it('maps only the two database hints', () => {
    expect(dayOfEntryProblemFromHint('close_too_early')).toBe('close_too_early');
    expect(dayOfEntryProblemFromHint('other')).toBeUndefined();
  });
  it('opens the existing registration', () => {
    expect(showEntryUrl('abc')).toBe('https://myk9show.com/shows/abc/register');
  });
});
