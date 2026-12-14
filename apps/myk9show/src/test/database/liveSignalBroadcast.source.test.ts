import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../../../../..');
const migration = readFileSync(
  resolve(
    repoRoot,
    'supabase/migrations/20261214141700_myk9_3021_broadcast_shows_announcements.sql'
  ),
  'utf8'
);

describe('MYK9-3021 shows and announcements broadcast migration', () => {
  it('sends ids only, never row data', () => {
    expect(migration).not.toContain('to_jsonb(');
    expect(migration).toContain("jsonb_build_object('id', v_id, 'op', TG_OP)");
  });

  it('reads OLD only on DELETE and NEW otherwise, so INSERT and DELETE never fault', () => {
    expect(migration).not.toContain('COALESCE(NEW.');
    expect(migration.match(/IF TG_OP = 'DELETE' THEN/g)).toHaveLength(2);
  });

  it('is advisory: a send failure warns and never aborts the write', () => {
    expect(migration.match(/EXCEPTION WHEN OTHERS THEN/g)).toHaveLength(2);
    expect(migration.match(/RAISE WARNING/g)).toHaveLength(2);
  });

  it('uses private topics gated by realtime.messages policies', () => {
    expect(migration).toContain("realtime.topic() = 'shows:changes'");
    expect(migration).toContain(':announcements$');
    expect(migration.match(/,\s*true\s*\)/g)).toHaveLength(2);
  });

  it('keeps the tables in the publication for older clients', () => {
    expect(migration).not.toContain('DROP TABLE');
  });

  it('locks the trigger functions away from API roles', () => {
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.broadcast_show_change()');
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.broadcast_announcement_change()');
  });
});
