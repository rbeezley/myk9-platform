import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(
    __dirname,
    '../../../../../supabase/migrations/20261217151300_myk9_3042_drop_shows_announcements_messages_from_realtime.sql'
  ),
  'utf8'
);

describe('MYK9-3042 publication drop', () => {
  it('drops exactly shows, show_announcements and show_messages, each behind an exists guard', () => {
    const drops = migration.match(/^\s*ALTER PUBLICATION supabase_realtime DROP TABLE [\w.]+;/gm);
    expect(drops?.map(line => line.trim())).toEqual([
      'ALTER PUBLICATION supabase_realtime DROP TABLE public.shows;',
      'ALTER PUBLICATION supabase_realtime DROP TABLE public.show_announcements;',
      'ALTER PUBLICATION supabase_realtime DROP TABLE public.show_messages;',
    ]);
    expect(migration.match(/IF EXISTS \(/g)).toHaveLength(3);
  });

  it('adds nothing and touches no other publication table', () => {
    expect(migration).not.toMatch(/^\s*ALTER PUBLICATION supabase_realtime ADD/m);
    expect(migration).not.toMatch(/^\s*ALTER TABLE/m);
  });
});
