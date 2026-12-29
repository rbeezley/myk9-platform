import { describe, it, expect } from 'vitest';
import {
  formatDogNameList,
  formatDogEntriesSubject,
  formatShowDateBlock,
  formatShowHeaderDateRange,
} from './myShowHeaderFormat';

/** Local midnight, the shape `parseShowDate` produces for a DATE column. */
function day(iso: string): Date {
  const [year, month, date] = iso.split('-').map(Number);
  return new Date(year, month - 1, date);
}

describe('formatShowHeaderDateRange', () => {
  it('renders a single day with its weekday', () => {
    expect(formatShowHeaderDateRange(day('2026-10-24'))).toBe('Sat, Oct 24');
  });

  it('collapses a same-month range', () => {
    expect(formatShowHeaderDateRange(day('2026-10-24'), day('2026-10-25'))).toBe(
      'Sat–Sun, Oct 24–25'
    );
  });

  it('spells both months when the range crosses a month boundary', () => {
    expect(formatShowHeaderDateRange(day('2026-10-31'), day('2026-11-01'))).toBe(
      'Sat, Oct 31 – Sun, Nov 1'
    );
  });

  it('treats an end date equal to the start as one day', () => {
    expect(formatShowHeaderDateRange(day('2026-10-24'), day('2026-10-24'))).toBe('Sat, Oct 24');
  });

  it('never prints a backwards range', () => {
    expect(formatShowHeaderDateRange(day('2026-10-25'), day('2026-10-24'))).toBe('Sun, Oct 25');
  });

  it('reads the calendar day from the local getters, not a UTC re-parse', () => {
    // 2026-01-01 local midnight is 2025-12-31 in UTC west of Greenwich. A
    // formatter that round-tripped through UTC would print Dec 31 here.
    expect(formatShowHeaderDateRange(day('2026-01-01'))).toMatch(/Jan 1$/);
  });

  it('returns an empty string for a missing or unparseable date', () => {
    expect(formatShowHeaderDateRange(undefined)).toBe('');
    expect(formatShowHeaderDateRange(new Date('not a date'))).toBe('');
  });
});

describe('formatDogEntriesSubject', () => {
  it('names up to three dogs possessively', () => {
    expect(formatDogEntriesSubject(['Scout'])).toBe("Scout's entry");
    expect(formatDogEntriesSubject(['Scout', 'Juni'])).toBe("Scout and Juni's entries");
    expect(formatDogEntriesSubject(['Scout', 'Juni', 'Willow'])).toBe(
      "Scout, Juni and Willow's entries"
    );
  });

  // MYK9-3724: "... and 1 more dog's entries" read awkwardly, so a long list leads with "Entries for".
  it('says "Entries for" and counts the rest past three', () => {
    expect(formatDogEntriesSubject(['Juni', 'Scout', 'Willow', 'Ranger'])).toBe(
      'Entries for Juni, Scout, Willow and 1 more dog'
    );
    expect(formatDogEntriesSubject(['Juni', 'Scout', 'Willow', 'Load 63', 'Load 62'])).toBe(
      'Entries for Juni, Scout, Willow and 2 more dogs'
    );
  });

  it('returns an empty string when there is nothing to name', () => {
    expect(formatDogEntriesSubject([])).toBe('');
    expect(formatDogEntriesSubject(['  '])).toBe('');
  });
});

describe('formatShowDateBlock', () => {
  it('shows one day under its month', () => {
    expect(formatShowDateBlock(day('2027-02-06'))).toEqual({ month: 'FEB', days: '6' });
  });

  it('shows a same-month range of days', () => {
    expect(formatShowDateBlock(day('2027-02-06'), day('2027-02-08'))).toEqual({
      month: 'FEB',
      days: '6–8',
    });
  });

  it('names both months when the show crosses a month boundary', () => {
    expect(formatShowDateBlock(day('2026-10-31'), day('2026-11-01'))).toEqual({
      month: 'OCT–NOV',
      days: '31–1',
    });
  });

  it('reads a same-day or backwards end as one day', () => {
    expect(formatShowDateBlock(day('2027-02-06'), day('2027-02-06'))).toEqual({
      month: 'FEB',
      days: '6',
    });
    expect(formatShowDateBlock(day('2027-02-06'), day('2027-02-01'))).toEqual({
      month: 'FEB',
      days: '6',
    });
  });

  it('gives no block without a usable start date', () => {
    expect(formatShowDateBlock(undefined)).toBeNull();
    expect(formatShowDateBlock(new Date('nope'))).toBeNull();
  });
});

describe('formatDogNameList', () => {
  it('names one, two or three dogs', () => {
    expect(formatDogNameList([])).toBe('');
    expect(formatDogNameList(['Scout'])).toBe('Scout');
    expect(formatDogNameList(['Scout', 'Juni'])).toBe('Scout and Juni');
    expect(formatDogNameList(['Scout', 'Juni', 'Willow'])).toBe('Scout, Juni and Willow');
  });

  it('names three and counts the rest', () => {
    expect(formatDogNameList(['Scout', 'Juni', 'Willow', 'Nova'])).toBe(
      'Scout, Juni, Willow and 1 more dog'
    );
    expect(formatDogNameList(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more dogs');
  });

  it('skips blank names', () => {
    expect(formatDogNameList(['Scout', ' ', 'Juni'])).toBe('Scout and Juni');
  });
});
