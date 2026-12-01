/**
 * MYK9-2675 (docs/plan-entry-window-times.md, PR 1): pins the shape of the entry-window-times
 * migration. The behavior is asserted by supabase/tests/entry_window_times_test.sql, which runs
 * only in CI; this keeps the two properties a later edit could lose without anything failing here:
 * every reader goes through the one window function, and the day-of rule is untouched (owner
 * decision D1 (b), 2026-12-01).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../../../..');
const sql = readFileSync(
  resolve(root, 'supabase/migrations/20261201231700_myk9_2675_entry_window_times.sql'),
  'utf8'
);
const previousSubmit = readFileSync(
  resolve(
    root,
    'supabase/migrations/20261201183700_myk9_2520_refuse_desk_payment_without_record_right.sql'
  ),
  'utf8'
);

/** One CREATE OR REPLACE FUNCTION body, from its header to the next top-level terminator. */
function functionSql(source: string, header: string): string {
  const start = source.indexOf(`CREATE OR REPLACE FUNCTION ${header}`);
  expect(start, `${header} is defined`).toBeGreaterThan(-1);
  const end = source.indexOf('\n$function$;', start);
  const dollar = source.indexOf('\n$$;', start);
  const stops = [end, dollar].filter(index => index > -1);
  return source.slice(start, Math.min(...stops));
}

describe('entry window times migration (MYK9-2675)', () => {
  it('adds both columns NOT NULL with the whole-day defaults', () => {
    expect(sql).toMatch(
      /ADD COLUMN IF NOT EXISTS entry_open_time time NOT NULL DEFAULT TIME '00:00'/
    );
    expect(sql).toMatch(
      /ADD COLUMN IF NOT EXISTS entry_close_time time NOT NULL DEFAULT TIME '23:59'/
    );
    // shows has table-level grants only; a column GRANT would make it a column-ACL table.
    expect(sql).not.toMatch(/GRANT\s+\w+\s*\(/);
  });

  it('resolves the window in the show zone and adds the closing minute', () => {
    const fn = functionSql(sql, 'private.show_entry_window(');
    expect(fn).toContain('FROM public.timezone_names n');
    expect(fn).toContain("INTERVAL '1 minute'");
    expect(fn).toContain('AT TIME ZONE z.tz');
    expect(sql).toContain(
      'REVOKE ALL ON FUNCTION private.show_entry_window(uuid, timestamptz, time, timestamptz, time) FROM authenticated;'
    );
  });

  it.each([
    'private.show_publish_blockers_for(',
    'public.submit_show_entries(',
    'public.update_own_entry_jump_height(',
    'public.request_own_entry_class_change(',
  ])('reads the window function in %s', header => {
    expect(functionSql(sql, header)).toContain('private.show_entry_window(');
  });

  // MYK9-1460: the zone comes from the indexed snapshot; the catalog view is a ~60 ms scan.
  it.each([
    'private.show_entry_window(',
    'private.show_publish_blockers_for(',
    'public.submit_show_entries(',
    'public.update_own_entry_jump_height(',
    'public.request_own_entry_class_change(',
  ])('%s never scans pg_timezone_names', header => {
    const fn = functionSql(sql, header);
    expect(fn).not.toContain('pg_timezone_names');
    expect(fn).not.toContain('show_time_zone(');
  });

  it('resolves the zone from the public.timezone_names snapshot, once', () => {
    const fn = functionSql(sql, 'private.show_entry_window(');
    expect(fn).toContain('FROM public.timezone_names n');
    expect(fn.match(/FROM public\.timezone_names/g)).toHaveLength(1);
    expect(fn).toContain('SECURITY DEFINER');
  });

  it('judges the publish blocker on the proposed row, never a lookup by id', () => {
    const fn = functionSql(sql, 'private.show_publish_blockers_for(');
    expect(fn).toContain('p_show.entry_open_time');
    expect(fn).toContain('p_show.entry_close_time');
    expect(fn).toContain('w.opens_at >= w.closes_at');
    expect(fn).not.toMatch(/FROM public\.shows/);
  });

  it('re-checks the gate on a time-only edit', () => {
    const gate = functionSql(sql, 'public.enforce_show_publish_gate(');
    expect(gate).toContain('NEW.entry_open_time IS DISTINCT FROM OLD.entry_open_time');
    expect(gate).toContain('NEW.entry_close_time IS DISTINCT FROM OLD.entry_close_time');
    expect(sql).toContain(
      'BEFORE INSERT OR UPDATE OF status, entry_open_date, entry_open_time, entry_close_date, entry_close_time, online_entries_enabled ON public.shows'
    );
  });

  it('create_show_with_children accepts the two times, defaulting to the whole day', () => {
    const fn = functionSql(sql, 'public.create_show_with_children(');
    expect(fn).toContain("COALESCE(NULLIF(p_show->>'entry_open_time', '')::time, TIME '00:00')");
    expect(fn).toContain("COALESCE(NULLIF(p_show->>'entry_close_time', '')::time, TIME '23:59')");
  });

  it('holds exhibitors to the moments and leaves officials exempt', () => {
    const fn = functionSql(sql, 'public.submit_show_entries(');
    expect(fn).toContain('AND now() < v_window_opens');
    expect(fn).toContain('AND now() >= v_window_closes');
    expect(fn).not.toMatch(/\(v_show_(open|close) AT TIME ZONE 'UTC'\)::date THEN/);
  });

  // D1 (b), 2026-12-01: the closing time only stops exhibitor entries.
  it('leaves the day-of expression exactly as it was', () => {
    const dayOf = (source: string): string => {
      const fn = functionSql(source, 'public.submit_show_entries(');
      const start = fn.indexOf('v_is_day_of_show := (');
      expect(start).toBeGreaterThan(-1);
      return fn.slice(start, fn.indexOf(');', start) + 2);
    };
    expect(dayOf(sql)).toBe(dayOf(previousSubmit));
  });
});
