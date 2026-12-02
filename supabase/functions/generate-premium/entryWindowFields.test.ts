import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { showTimeZoneFromTrials } from '../_shared/firstTrialTimeZone';

// MYK9-2678: the premium PDF prints the entry window's clock times and zone, so the function
// selects them and returns them beside the dates.
describe('generate-premium entry window fields (MYK9-2678)', () => {
  const source = readFileSync(join(__dirname, 'index.ts'), 'utf8');

  it('reads both times and the trial zone, and returns them with the resolved zone', () => {
    expect(source).toContain('entry_open_time, entry_close_time');
    expect(source).toMatch(/trials\(\s*id, name, date, timezone,/);
    expect(source).toContain('entryOpenTime: show.entry_open_time,');
    expect(source).toContain('entryCloseTime: show.entry_close_time,');
    expect(source).toContain(
      'entryWindowTimeZone: showTimeZoneFromTrials(show.trials as ShowTrialZoneRow[] | null),'
    );
  });

  it('resolves the zone as the server does: first trial by date, then id, else Eastern', () => {
    expect(
      showTimeZoneFromTrials([
        { id: 'b', date: '2026-06-02', timezone: 'America/Denver' },
        { id: 'a', date: '2026-06-01', timezone: 'America/Chicago' },
      ])
    ).toBe('America/Chicago');
    expect(showTimeZoneFromTrials([])).toBe('America/New_York');
    expect(showTimeZoneFromTrials([{ id: 'a', date: null, timezone: 'Mars/Olympus' }])).toBe(
      'America/New_York'
    );
    expect(
      showTimeZoneFromTrials([
        { id: 'a', date: null, timezone: 'America/Denver' },
        { id: 'b', date: '2026-06-01', timezone: 'America/Phoenix' },
      ])
    ).toBe('America/Phoenix');
  });
});
