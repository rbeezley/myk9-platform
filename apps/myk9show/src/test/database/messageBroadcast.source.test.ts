import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(
    __dirname,
    '../../../../../supabase/migrations/20261214154300_myk9_3021_broadcast_messages.sql'
  ),
  'utf8'
);

describe('MYK9-3021 message broadcast migration', () => {
  it('sends ids only, never the message text', () => {
    expect(migration).not.toContain('to_jsonb(');
    expect(migration).not.toMatch(/'body'/);
  });

  it('is advisory: a send failure warns and never aborts the write', () => {
    expect(migration.match(/EXCEPTION WHEN OTHERS THEN/g)).toHaveLength(2);
    expect(migration).toContain('RAISE WARNING');
  });

  it('keeps an exhibitor to their own topic and gates staff with the thread-read predicates', () => {
    expect(migration).toContain("'user:' || (SELECT auth.uid())::text || ':messages'");
    expect(migration).toContain('public.is_trial_secretary(s.club_id)');
    expect(migration).toContain('public.is_club_admin(s.club_id)');
    expect(migration).toContain('public.is_platform_admin()');
    expect(migration).toContain('s.club_id IS NOT NULL');
    // A platform admin reads every thread, so the admin arm sits outside the club guard.
    expect(migration).toMatch(/\)\s*OR public\.is_platform_admin\(\)\s*\)\s*\)/);
  });

  it('only touches NEW, since it never fires on DELETE', () => {
    expect(migration).not.toContain('OLD.thread_id');
    expect(migration).toContain('AFTER INSERT');
    expect(migration).toContain('AFTER UPDATE');
    expect(migration).not.toMatch(/AFTER (INSERT OR UPDATE OR )?DELETE/);
  });

  it('keeps the tables in the publication for older clients', () => {
    expect(migration).not.toContain('DROP TABLE');
  });

  it('locks the trigger function away from API roles', () => {
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.broadcast_show_message_change()');
  });
});
