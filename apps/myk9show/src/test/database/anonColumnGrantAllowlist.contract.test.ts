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

const COLUMN_GRANT = /^GRANT SELECT ?\([^)]*\) ON (?:TABLE )?(?:public\.)?(\w+) TO .*\banon\b/i;

/** Columns anon holds on `table` after every migration's GRANT, REVOKE and DROP COLUMN. */
function grantedColumns(table: string, statements: string[]): string[] {
  const on = `ON (?:TABLE )?(?:public\\.)?${table}\\b`;
  const grant = new RegExp(`^GRANT SELECT ?\\(([^)]*)\\) ${on} TO .*\\banon\\b`, 'i');
  const revokeAll = new RegExp(
    `^REVOKE (?:ALL(?: PRIVILEGES)?|SELECT) ${on} FROM .*\\banon\\b`,
    'i'
  );
  const revoke = new RegExp(`^REVOKE SELECT ?\\(([^)]*)\\) ${on} FROM .*\\banon\\b`, 'i');
  const dropColumn = new RegExp(
    `^ALTER TABLE (?:public\\.)?${table} DROP COLUMN (?:IF EXISTS )?(\\w+)`,
    'i'
  );
  const dropTable = new RegExp(`^DROP TABLE (?:IF EXISTS )?(?:public\\.)?${table}\\b`, 'i');
  const list = (match: RegExpMatchArray) =>
    match[1].split(',').map(column => column.trim().toLowerCase());

  const columns = new Set<string>();
  for (const statement of statements) {
    const granted = statement.match(grant);
    const revoked = statement.match(revoke);
    const dropped = statement.match(dropColumn);
    if (granted) list(granted).forEach(column => columns.add(column));
    if (revoked) list(revoked).forEach(column => columns.delete(column));
    if (revokeAll.test(statement) || dropTable.test(statement)) columns.clear();
    if (dropped) columns.delete(dropped[1].toLowerCase());
  }
  return [...columns].sort();
}

/** Every table anon ends up holding column grants on, found in the migrations themselves. */
function anonColumnGrants(statements: string[]): Record<string, string[]> {
  const tables = new Set(
    statements.flatMap(statement => statement.match(COLUMN_GRANT)?.[1].toLowerCase() ?? [])
  );
  return Object.fromEntries(
    [...tables]
      .map(table => [table, grantedColumns(table, statements)] as const)
      .filter(([, columns]) => columns.length > 0)
  );
}

const ALLOWED = Object.fromEntries(
  Object.entries(ANON_COLUMN_ALLOWLIST).map(([table, columns]) => [table, [...columns].sort()])
);

describe('anon column grants in the migrations match the health check allowlist', () => {
  it('holds exactly the allowlisted tables and columns', () => {
    expect(anonColumnGrants(STATEMENTS)).toEqual(ALLOWED);
  });

  it('notices a grant on a table the allowlist does not name', () => {
    const grant = 'GRANT SELECT (id) ON public.dog_favorites TO anon';
    expect(anonColumnGrants([...STATEMENTS, grant])).toHaveProperty('dog_favorites', ['id']);
  });
});
