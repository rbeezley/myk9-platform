/**
 * MYK9-93 / MYK9-2746 — the health check's anon column allowlist must say what the
 * migrations say.
 *
 * `/admin/health` compares the applied database with ANON_COLUMN_ALLOWLIST, so a
 * migration that grants anon a new column without adding it there turns the check red
 * after the database push. That happened twice. This replays the migration text's
 * column grants so the omission fails in CI instead.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANON_COLUMN_ALLOWLIST } from '../../../supabase/functions/_shared/anonGrantChecks';

const MIGRATIONS_DIR = resolve(__dirname, '../../../../../supabase/migrations');

const STATEMENTS = readdirSync(MIGRATIONS_DIR)
  .filter(name => name.endsWith('.sql'))
  .sort()
  .flatMap(name =>
    readFileSync(resolve(MIGRATIONS_DIR, name), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/--[^\n]*/g, ' ')
      .split(';')
      .map(statement => statement.replace(/\s+/g, ' ').trim())
  );

/** Columns anon holds on `table` after every migration's GRANT, REVOKE and DROP COLUMN. */
function grantedColumns(table: string): string[] {
  const on = `ON (?:TABLE )?(?:public\\.)?${table}`;
  const grant = new RegExp(`^GRANT SELECT ?\\(([^)]*)\\) ${on} TO .*\\banon\\b`, 'i');
  const revokeAll = new RegExp(
    `^REVOKE (?:ALL(?: PRIVILEGES)?|SELECT) ${on} FROM .*\\banon\\b`,
    'i'
  );
  const revoke = new RegExp(`^REVOKE SELECT ?\\(([^)]*)\\) ${on} FROM .*\\banon\\b`, 'i');
  const drop = new RegExp(
    `^ALTER TABLE (?:public\\.)?${table} DROP COLUMN (?:IF EXISTS )?(\\w+)`,
    'i'
  );
  const list = (match: RegExpMatchArray) =>
    match[1].split(',').map(column => column.trim().toLowerCase());

  const columns = new Set<string>();
  for (const statement of STATEMENTS) {
    const granted = statement.match(grant);
    const revoked = statement.match(revoke);
    const dropped = statement.match(drop);
    if (granted) list(granted).forEach(column => columns.add(column));
    if (revoked) list(revoked).forEach(column => columns.delete(column));
    if (revokeAll.test(statement)) columns.clear();
    if (dropped) columns.delete(dropped[1].toLowerCase());
  }
  return [...columns].sort();
}

describe('anon column grants in the migrations match the health check allowlist', () => {
  it.each(Object.entries(ANON_COLUMN_ALLOWLIST))('%s', (table, allowed) => {
    expect(grantedColumns(table)).toEqual([...allowed].sort());
  });
});
