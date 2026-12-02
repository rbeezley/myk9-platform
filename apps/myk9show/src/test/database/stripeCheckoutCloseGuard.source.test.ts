import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';

/**
 * Source-level contract for exhibitor-closed-show-server-guard (online path).
 *
 * stripe-checkout already failed closed after entries closed, but it compared
 * `Date.now()` against `new Date(entry_close_date).getTime()`. entry_close_date
 * is a timestamptz stored as midnight UTC of the typed calendar date, so that
 * instant compare closed online entry ~a day early for shows west of UTC (e.g.
 * 8pm ET the evening before an Eastern show's stated close date), disagreeing
 * with the client cart gate. This pins the timezone-anchored calendar-day fix.
 */
const source = readFileSync(
  resolve(__dirname, '../../../supabase/functions/stripe-checkout/index.ts'),
  'utf8'
);

describe('stripe-checkout entry-window gate', () => {
  it('no longer closes on a raw UTC-instant compare of entry_close_date', () => {
    expect(source).not.toContain('new Date(showFees.entry_close_date).getTime()');
    expect(source).not.toContain('new Date(showFees.entry_open_date).getTime()');
  });

  it('compares the opening and closing moments in the show timezone (MYK9-2676)', () => {
    // The calendar-day compare was replaced by real entry times (MYK9-2613 option A).
    // Boundary behavior lives in stripe-checkout/entryWindowGate.test.ts and
    // _shared/showTimeZone.instant.test.ts; this pins the wiring.
    expect(source).toContain('entry_open_time');
    expect(source).toContain('entry_close_time');
    expect(source).toContain(
      'entryWindowRefusal(showFees as ShowEntryWindowFields, showTz, new Date())'
    );
    expect(source).not.toContain('todayLocal > closeDay');
  });

  it('resolves the show timezone from the primary trial with a default', () => {
    // MYK9-1198: read with the show, chosen by the submit_show_entries rule
    // (first by date, undated last, then id; America/New_York fallback), which
    // showTimeZoneFromTrials implements and authoritativeFee.showZone.test.ts runs.
    expect(source).toContain('trials(id, date, timezone)');
    expect(source).toContain('const showTz = showTimeZoneFromTrials(');
  });

  it('still fails closed with 403 when the window is closed', () => {
    // The refusal text lives in entryWindowGate.ts; the handler returns it as a 403.
    expect(source).toMatch(
      /if \(windowRefusal\) \{\s*return corsResponse\(corsHeaders, \{ error: windowRefusal \}, 403\);/
    );
  });
});
