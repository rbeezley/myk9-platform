import { describe, it, expect } from 'vitest';
import {
  buildSlots,
  isolatedSlots,
  missingSpans,
  opensDuringDay,
  peakSlot,
  rangeWindow,
  shiftDay,
  SLOT_MS,
  type PresenceDayData,
} from './presenceDay';

const START = '2026-12-21T06:00:00Z'; // midnight Central
const at = (minutes: number) => new Date(Date.parse(START) + minutes * 60_000).toISOString();

const day = (over: Partial<PresenceDayData> = {}): PresenceDayData => ({
  day: '2026-12-21',
  today: '2026-12-21',
  day_start: START,
  day_end: '2026-12-22T06:00:00Z',
  first_recorded_at: '2026-12-13T00:00:00Z',
  zeros_recorded_since: '2026-12-13T00:00:00Z',
  last_count_at: null,
  entry_opens_at: null,
  points: [],
  shows: [],
  ...over,
});

describe('buildSlots', () => {
  const now = Date.parse(at(30));

  it('keeps a counted zero apart from a slot with no count', () => {
    const slots = buildSlots(
      day({
        points: [
          { at: at(3), users: 0 },
          { at: at(13), users: 4 },
        ],
      }),
      now
    );
    expect(slots.map(s => s.users)).toEqual([0, null, 4, null, null]);
    expect(missingSpans(slots)).toEqual([
      [Date.parse(at(5)), Date.parse(at(10))],
      [Date.parse(at(15)), Date.parse(at(25))],
    ]);
  });

  it('reads an empty slot as zero from before zeros were stored', () => {
    const slots = buildSlots(
      day({ zeros_recorded_since: at(10), points: [{ at: at(13), users: 2 }] }),
      now
    );
    expect(slots.map(s => s.users)).toEqual([0, 0, 2, null, null]);
  });

  it('claims nothing for time before the first count ever taken', () => {
    const slots = buildSlots(day({ first_recorded_at: at(8), zeros_recorded_since: null }), now);
    expect(slots.map(s => s.users)).toEqual([null, 0, 0, 0, 0]);
  });

  it('calls a skipped run missing at once when a later run has arrived', () => {
    const slots = buildSlots(
      day({
        points: [
          { at: at(13), users: 2 },
          { at: at(23), users: 3 },
        ],
      }),
      Date.parse(at(24))
    );
    expect(slots.map(s => s.users)).toEqual([null, null, 2, null, 3]);
  });

  it('marks a count with no counted neighbour, which a line cannot draw', () => {
    expect([
      ...isolatedSlots([
        { t: 1, users: 4, signedOut: null },
        { t: 2, users: null, signedOut: null },
        { t: 3, users: 5, signedOut: null },
        { t: 4, users: 6, signedOut: null },
        { t: 5, users: null, signedOut: null },
        { t: 6, users: 0, signedOut: null },
      ]),
    ]).toEqual([1, 6]);
  });

  it('leaves the rest of today blank', () => {
    expect(buildSlots(day(), now)).toHaveLength(5);
  });

  it('covers a 25-hour day', () => {
    const long = day({ day_start: '2026-11-01T05:00:00Z', day_end: '2026-11-02T06:00:00Z' });
    expect(buildSlots(long, Date.parse('2026-12-01T00:00:00Z'))).toHaveLength(
      (25 * 60 * 60_000) / SLOT_MS
    );
  });
});

describe('peakSlot, rangeWindow, shiftDay', () => {
  it('takes the first time the peak was reached, and none when nothing was counted', () => {
    expect(
      peakSlot([
        { t: 1, users: 3, signedOut: null },
        { t: 2, users: null, signedOut: null },
        { t: 3, users: 3, signedOut: null },
      ])
    ).toEqual({ t: 1, users: 3 });
    expect(peakSlot([{ t: 1, users: null, signedOut: null }])).toBeNull();
  });

  it('centres an hour either side of the entry opening', () => {
    const data = day({ entry_opens_at: at(18 * 60) });
    expect(rangeWindow(data, 'opening', 0)).toEqual([
      Date.parse(at(17 * 60)),
      Date.parse(at(19 * 60)),
    ]);
  });

  it('shows the last two hours up to now, and the whole day when nothing opens', () => {
    expect(rangeWindow(day(), 'recent', Date.parse(at(600)))).toEqual([
      Date.parse(at(480)),
      Date.parse(at(600)),
    ]);
    expect(rangeWindow(day(), 'opening', 0)).toEqual([
      Date.parse(START),
      Date.parse('2026-12-22T06:00:00Z'),
    ]);
  });

  it('says whether entries opened during the day, excluding the next midnight', () => {
    expect(opensDuringDay(day({ entry_opens_at: START }))).toBe(true);
    expect(opensDuringDay(day({ entry_opens_at: at(24 * 60) }))).toBe(false);
  });

  it('moves a calendar day across a month end', () => {
    expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30');
  });
});

describe('signed-out peak at the 3 AM id change', () => {
  const slot = (iso: string, signedOut: number) => ({ t: Date.parse(iso), users: 0, signedOut });

  it('leaves out the count that sees a device under its old and new ids', () => {
    // 09:03Z is 3:03 AM Central in December.
    const slots = [slot('2026-12-24T08:58:00Z', 1), slot('2026-12-24T09:03:00Z', 2)];
    expect(peakSlot(slots, 'signedOut')).toEqual({ t: slots[0]!.t, users: 1 });
  });

  it('counts from 3:08 on, and goes by the Central clock in summer', () => {
    expect(peakSlot([slot('2026-12-24T09:08:00Z', 2)], 'signedOut')?.users).toBe(2);
    // 08:03Z is 3:03 AM Central daylight time.
    expect(peakSlot([slot('2026-07-01T08:03:00Z', 2)], 'signedOut')).toBeNull();
  });

  it('keeps every signed-in count', () => {
    expect(peakSlot([{ ...slot('2026-12-24T09:03:00Z', 2), users: 4 }])?.users).toBe(4);
  });
});
