import { describe, expect, it } from 'vitest';
import { daysUntil, isBeforeShow } from '../showStateCard';

const zone = 'America/Chicago';
const at = (iso: string) => new Date(iso);

describe('isBeforeShow', () => {
  const show = { startDate: '2026-12-26', timeZones: [zone] };

  it.each([
    ['2026-12-25T23:00:00-06:00', true],
    ['2026-12-26T00:30:00-06:00', false],
  ])('at %s is %s, by the trial zone', (now, before) => {
    expect(isBeforeShow({ ...show, now: at(now) })).toBe(before);
  });

  it('says nothing for a cancelled or undated show, or before the trials load', () => {
    const now = at('2026-12-20T12:00:00Z');
    expect(isBeforeShow({ ...show, status: 'cancelled', now })).toBe(false);
    expect(isBeforeShow({ ...show, startDate: '', now })).toBe(false);
    expect(isBeforeShow({ ...show, timeZones: [], now })).toBe(false);
  });

  it('at a mixed-zone show is over once one trial zone reaches the first day', () => {
    const timeZones = ['America/New_York', 'America/Los_Angeles'];
    expect(isBeforeShow({ ...show, timeZones, now: at('2026-12-26T06:00:00Z') })).toBe(false);
  });
});

describe('daysUntil', () => {
  it('counts down from the trial zone furthest ahead', () => {
    // Midnight has passed in New York only.
    const now = at('2026-12-25T06:00:00Z');
    expect(daysUntil('2026-12-26', ['America/Los_Angeles', 'America/New_York'], now)).toBe(
      'Tomorrow'
    );
  });

  it('counts the days until the first one', () => {
    expect(daysUntil('2026-12-26', [zone], at('2026-12-20T12:00:00Z'))).toBe('In 6 days');
    expect(daysUntil('2026-12-26', [zone], at('2026-12-25T12:00:00Z'))).toBe('Tomorrow');
  });
});
