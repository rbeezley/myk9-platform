import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { CLASS_AUTHENTICATED_COLUMNS } from './reads';

/**
 * MYK9-3244: `replication_class_bundle` returns class rows built from an explicit column list,
 * and the device stores them exactly as it stores the per-table read
 * (`CLASS_AUTHENTICATED_COLUMN_SELECT`). Parsed from the LATEST migration that defines the
 * function: a column added to the client select but not to the bundle would leave that value
 * missing on every cold device that took the bundle.
 */
const MIGRATIONS_DIR = resolve(__dirname, '../../../../../../supabase/migrations');
const DEFINES_BUNDLE = /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.replication_class_bundle\s*\(/i;
const CLASS_COLUMN_LIST =
  /cls\s+AS\s+MATERIALIZED\s*\(\s*SELECT\s+([\s\S]*?)\s+FROM\s+public\.classes\b/i;

function bundleClassColumns(): string[] {
  const latest = readdirSync(MIGRATIONS_DIR)
    .filter(name => name.endsWith('.sql'))
    .sort()
    .filter(name => DEFINES_BUNDLE.test(readFileSync(resolve(MIGRATIONS_DIR, name), 'utf8')))
    .at(-1);
  if (!latest) throw new Error('no migration defines replication_class_bundle');
  const match = readFileSync(resolve(MIGRATIONS_DIR, latest), 'utf8').match(CLASS_COLUMN_LIST);
  if (!match) throw new Error(`${latest}: no class column list found`);
  return match[1]!
    .split(',')
    .map(column => column.trim().replace(/^c\./, ''))
    .filter(Boolean);
}

describe('replication_class_bundle class columns', () => {
  it('returns exactly the authenticated class select', () => {
    expect([...bundleClassColumns()].sort()).toEqual([...CLASS_AUTHENTICATED_COLUMNS].sort());
  });

  it('never returns the official-only hide count', () => {
    expect(bundleClassColumns()).not.toContain('num_hides');
  });
});
