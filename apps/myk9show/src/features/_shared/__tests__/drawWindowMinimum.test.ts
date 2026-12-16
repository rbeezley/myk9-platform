import { describe, expect, it } from 'vitest';
import {
  drawWindowEarliestEnd,
  drawWindowProblem,
  drawWindowRefusalMessage,
  formatDrawWindowMoment,
} from '../drawWindowMinimum';

const window = (over: Parameters<typeof drawWindowProblem>[0]) => ({
  entryOpenDate: '2027-03-01',
  entryOpenTime: '09:00',
  entryCloseDate: '2027-03-20',
  entryCloseTime: '17:00',
  ...over,
});

describe('drawWindowProblem (MYK9-3070)', () => {
  it('accepts exactly 7 days to the minute', () => {
    expect(
      drawWindowProblem(window({ entryCloseDate: '2027-03-08', entryCloseTime: '09:00' }))
    ).toBeNull();
  });

  it('refuses a minute short of 7 days and names the earliest end', () => {
    const message = drawWindowProblem(
      window({ entryCloseDate: '2027-03-08', entryCloseTime: '08:59' })
    );
    expect(message).toMatch(/at least 7 days/);
    expect(message).toContain('March 8, 2027 at 9:00 AM');
  });

  it('measures the draw period end when it is earlier than the entry close', () => {
    expect(
      drawWindowProblem(window({ drawCloseDate: '2027-03-05', drawCloseTime: '17:00' }))
    ).toMatch(/March 8, 2027 at 9:00 AM/);
    expect(
      drawWindowProblem(window({ drawCloseDate: '2027-03-09', drawCloseTime: '12:00' }))
    ).toBeNull();
  });

  it('holds a draw period end past the entry close to the entry close', () => {
    expect(
      drawWindowProblem(
        window({
          entryCloseDate: '2027-03-04',
          drawCloseDate: '2027-03-30',
          drawCloseTime: '12:00',
        })
      )
    ).toMatch(/at least 7 days/);
  });

  it('ignores a draw period end at or before entries open', () => {
    expect(
      drawWindowProblem(window({ drawCloseDate: '2027-03-01', drawCloseTime: '09:00' }))
    ).toBeNull();
  });

  it('uses the whole-day defaults: 00:00 open, 23:59 close', () => {
    const days = (close: string) =>
      drawWindowProblem({ entryOpenDate: '2027-03-01', entryCloseDate: close });
    expect(days('2027-03-08')).toBeNull();
    expect(days('2027-03-07')).toMatch(/March 8, 2027 at 12:00 AM/);
  });

  it('has nothing to measure without an opening day or an end', () => {
    expect(drawWindowEarliestEnd({ entryCloseDate: '2027-03-02' })).toBeNull();
    expect(drawWindowEarliestEnd({ entryOpenDate: '2027-03-01' })).toBeNull();
  });

  it('reads stored midnight-UTC days as the day they name', () => {
    expect(
      drawWindowProblem({
        entryOpenDate: '2027-03-01T00:00:00+00:00',
        entryCloseDate: '2027-03-03T00:00:00+00:00',
      })
    ).toMatch(/at least 7 days/);
  });
});

describe('formatDrawWindowMoment', () => {
  it('writes noon and midnight in 12-hour time', () => {
    expect(formatDrawWindowMoment(Date.UTC(2027, 2, 8, 12, 5))).toBe('March 8, 2027 at 12:05 PM');
    expect(formatDrawWindowMoment(Date.UTC(2027, 2, 8, 0, 0))).toBe('March 8, 2027 at 12:00 AM');
  });
});

describe('drawWindowRefusalMessage', () => {
  it('returns the database refusal and nothing else', () => {
    const message =
      'A random draw needs entries open for at least 7 days before the draw. Move it.';
    expect(drawWindowRefusalMessage({ code: '22023', message })).toBe(message);
    expect(drawWindowRefusalMessage({ code: '22023', message: 'Invalid note' })).toBeNull();
    expect(drawWindowRefusalMessage({ code: '55000', message })).toBeNull();
    expect(drawWindowRefusalMessage(null)).toBeNull();
  });
});
