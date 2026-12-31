import { describe, expect, it } from 'vitest';
import type { ReportEntry } from '@/lib/reports/types';
import type { DbClass, DbTrial } from '@/types/database-mappings';
import { trialClassTimes } from '../trialClassTimes';

const trial = { id: 't1', timezone: 'America/Chicago' } as DbTrial;

const cls = (id: string, start: string | null, end: string | null, extra: object = {}) =>
  ({
    id,
    status: 'upcoming',
    deleted_at: null,
    actual_start_time: start && `2027-01-09T${start}:00.000Z`,
    actual_end_time: end && `2027-01-09T${end}:00.000Z`,
    ...extra,
  }) as DbClass;

const runner = (classId: string, entry: Partial<ReportEntry> = {}) => ({
  classId,
  entry: { entryStatus: 'confirmed', ...entry } as ReportEntry,
});

describe('trialClassTimes (MYK9-3835)', () => {
  it("takes the first start and the last finish in the trial's time zone", () => {
    expect(
      trialClassTimes(
        trial,
        [cls('a', '15:00', '16:30'), cls('b', '14:05', '15:00'), cls('c', '17:00', '22:10')],
        []
      )
    ).toEqual({ classStartTime: '8:05 AM', classEndTime: '4:10 PM' });
  });

  it('states no conclusion while a class with dogs has not finished', () => {
    expect(
      trialClassTimes(trial, [cls('a', '15:00', '16:00'), cls('b', null, null)], [runner('b')])
    ).toEqual({ classStartTime: '9:00 AM' });
    expect(trialClassTimes(trial, [cls('a', '15:00', null)], [])).toEqual({
      classStartTime: '9:00 AM',
    });
  });

  it('does not wait on a cancelled class, an empty one, or one whose dogs all left', () => {
    const classes = [
      cls('a', '15:00', '16:00'),
      cls('gone', null, null, { status: 'cancelled' }),
      cls('empty', null, null),
      cls('left', null, null),
    ];
    expect(
      trialClassTimes(trial, classes, [
        runner('gone'),
        runner('left', { entryStatus: 'withdrawn' }),
      ])
    ).toEqual({ classStartTime: '9:00 AM', classEndTime: '10:00 AM' });
  });

  it('is blank when nothing has started', () => {
    expect(trialClassTimes(trial, [cls('a', null, null)], [runner('a')])).toEqual({});
  });
});
