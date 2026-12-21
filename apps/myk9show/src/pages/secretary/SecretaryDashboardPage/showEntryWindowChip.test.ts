import { describe, expect, it } from 'vitest';
import { buildEntryStatusCard } from '@/features/show-map/cockpit/entryStatusCardModel';
import { entriesCloseText, entriesOpenText, showEntryChip } from './showEntryWindowChip';

// Opens Dec 23 08:00 and closes Dec 27 17:00, America/Chicago (CST, UTC-6):
// opening 14:00Z Dec 23; the 17:00 minute is the last one taken, so refused from 23:01Z Dec 27.
const FIELDS = {
  entryOpenDate: '2026-12-23',
  entryOpenTime: '08:00',
  entryCloseDate: '2026-12-27',
  entryCloseTime: '17:00',
};
const CHICAGO = 'America/Chicago';
const at = (iso: string) => new Date(iso);

function entryFormsPill(now: Date, timeZone = CHICAGO, fields = FIELDS) {
  return buildEntryStatusCard({
    status: 'published',
    timeZone,
    now,
    steps: { state: 'ready', count: 0 },
    ...fields,
  })?.pill;
}

describe('showEntryChip', () => {
  it('says the opening is ahead before entries open, not "Entries open"', () => {
    const now = at('2026-12-20T18:00:00Z');
    const chip = showEntryChip(FIELDS, CHICAGO, now);
    expect(chip.label).toBe('Entries open in 3 days');
    // Entry Forms' pill is the bare countdown; the dashboard prefixes it so it reads beside "In 12 days".
    expect(entryFormsPill(now)).toBe('Opens in 3 days');
    expect(chip.closesIn).toBeNull();
  });

  it('is still not open one second before the opening', () => {
    expect(showEntryChip(FIELDS, CHICAGO, at('2026-12-23T13:59:59Z')).label).toBe(
      'Entries open in under an hour'
    );
  });

  it('is open at the opening moment', () => {
    const now = at('2026-12-23T14:00:00Z');
    const chip = showEntryChip(FIELDS, CHICAGO, now);
    expect(chip.label).toBe('Entries open');
    expect(entryFormsPill(now)).toBe('Entries open');
    expect(chip.closesIn).toBe('Entries close in 5 days');
    expect(chip.urgent).toBe(true);
  });

  it('stays open through the inclusive closing minute and closes the minute after', () => {
    const lastSecond = at('2026-12-27T23:00:59Z');
    expect(showEntryChip(FIELDS, CHICAGO, lastSecond).label).toBe('Entries open');
    expect(entryFormsPill(lastSecond)).toBe('Entries open');
    const after = at('2026-12-27T23:01:00Z');
    const closed = showEntryChip(FIELDS, CHICAGO, after);
    expect(closed.label).toBe('Entries closed');
    expect(closed.label).toBe(entryFormsPill(after));
    expect(closed.closesIn).toBeNull();
    expect(closed.urgent).toBe(false);
  });

  it('judges the window in the show zone, whatever the viewer is in', () => {
    // 14:00Z is 08:00 in Chicago but only 06:00 in Honolulu and 15:00 in Berlin.
    const now = at('2026-12-23T14:00:00Z');
    expect(showEntryChip(FIELDS, CHICAGO, now).label).toBe('Entries open');
    expect(showEntryChip(FIELDS, 'Pacific/Honolulu', now).label).toBe('Entries open in 4 hours');
    expect(showEntryChip(FIELDS, 'Europe/Berlin', now).label).toBe('Entries open');
    expect(entryFormsPill(now, 'Pacific/Honolulu')).toBe('Opens in 4 hours');
  });

  it('does not claim entries are open when either date is missing', () => {
    const now = at('2026-12-24T12:00:00Z');
    for (const fields of [
      {},
      { ...FIELDS, entryOpenDate: null },
      { ...FIELDS, entryCloseDate: '' },
    ]) {
      const chip = showEntryChip(fields, CHICAGO, now);
      expect(chip.label).toBe('Entry dates not set');
      expect(chip.closesIn).toBeNull();
      expect(chip.urgent).toBe(false);
    }
  });

  it('reads a day-only window as the whole days', () => {
    const fields = { entryOpenDate: '2026-12-23', entryCloseDate: '2026-12-27' };
    expect(showEntryChip(fields, CHICAGO, at('2026-12-23T05:59:59Z')).label).toMatch(
      /^Entries open in/
    );
    expect(showEntryChip(fields, CHICAGO, at('2026-12-23T06:00:00Z')).label).toBe('Entries open');
    expect(showEntryChip(fields, CHICAGO, at('2026-12-28T05:59:59Z')).label).toBe('Entries open');
    expect(showEntryChip(fields, CHICAGO, at('2026-12-28T06:00:00Z')).label).toBe('Entries closed');
  });

  it('only warns about the close inside the final two weeks', () => {
    const fields = { entryOpenDate: '2026-11-01', entryCloseDate: '2027-01-31' };
    expect(showEntryChip(fields, CHICAGO, at('2026-12-20T12:00:00Z')).closesIn).toBeNull();
    const near = showEntryChip(fields, CHICAGO, at('2027-01-20T12:00:00Z'));
    expect(near.closesIn).toBe('Entries close in 12 days');
    expect(near.urgent).toBe(false);
  });
});

describe('entry countdown wording', () => {
  it('words the close and the open the same way on the card and the strip', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    const later = new Date('2026-12-24T12:00:00Z');
    expect(entriesCloseText(later, now)).toBe('Entries close in 3 days');
    expect(entriesOpenText(later, now)).toBe('Entries open in 3 days');
  });
});
