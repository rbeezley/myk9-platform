import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertNoUntrackedMigrations } from './untrackedMigrations';

type TableSecurityState = {
  rlsEnabled: boolean;
  rlsForced: boolean;
};

type MigrationSource = {
  name: string;
  sql: string;
};

const repoRoot = resolve(__dirname, '../../../../..');
const migrationsDir = resolve(repoRoot, 'supabase/migrations');
assertNoUntrackedMigrations();

const remediationMigration = resolve(migrationsDir, '20260711170000_force_rls_go_live_gap.sql');
const liveVerifier = resolve(repoRoot, 'scripts/qa/db-security/force-rls-live.sql');

function maskSqlNonCode(sql: string): string {
  let masked = '';
  let index = 0;

  const maskCharacter = (character: string): string =>
    character === '\n' || character === '\r' ? character : ' ';

  while (index < sql.length) {
    if (sql.startsWith('--', index)) {
      while (index < sql.length && sql[index] !== '\n') {
        masked += ' ';
        index += 1;
      }
      continue;
    }

    if (sql.startsWith('/*', index)) {
      let depth = 1;
      masked += '  ';
      index += 2;

      while (index < sql.length && depth > 0) {
        if (sql.startsWith('/*', index)) {
          depth += 1;
          masked += '  ';
          index += 2;
        } else if (sql.startsWith('*/', index)) {
          depth -= 1;
          masked += '  ';
          index += 2;
        } else {
          masked += maskCharacter(sql[index]);
          index += 1;
        }
      }
      continue;
    }

    if (sql[index] === "'") {
      const priorCharacter = sql[index - 1];
      const characterBeforePrefix = sql[index - 2];
      const allowsBackslashEscapes =
        priorCharacter?.toLowerCase() === 'e' &&
        (!characterBeforePrefix || !/[a-z0-9_$]/i.test(characterBeforePrefix));

      masked += ' ';
      index += 1;

      while (index < sql.length) {
        if (sql[index] === "'" && sql[index + 1] === "'") {
          masked += '  ';
          index += 2;
        } else if (allowsBackslashEscapes && sql[index] === '\\' && index + 1 < sql.length) {
          masked += '  ';
          index += 2;
        } else if (sql[index] === "'") {
          masked += ' ';
          index += 1;
          break;
        } else {
          masked += maskCharacter(sql[index]);
          index += 1;
        }
      }
      continue;
    }

    if (sql[index] === '$') {
      const delimiter = sql.slice(index).match(/^\$(?:[a-z_][a-z0-9_]*)?\$/i)?.[0];
      if (delimiter) {
        const closingIndex = sql.indexOf(delimiter, index + delimiter.length);
        const bodyStart = index + delimiter.length;
        const bodyEnd = closingIndex === -1 ? sql.length : closingIndex;
        const statementPrefix = masked.slice(0, index).split(';').at(-1)?.trim() ?? '';
        const isAnonymousDoBlock = /^do(?:\s+language\s+(?:"[^"]+"|[a-z_][a-z0-9_$]*))?$/i.test(
          statementPrefix
        );
        const body = sql.slice(bodyStart, bodyEnd);

        if (
          isAnonymousDoBlock &&
          /\b(?:enable|disable|force|no\s+force)\s+row\s+level\s+security\b/i.test(body)
        ) {
          throw new Error(
            'RLS operations inside anonymous DO blocks are not supported; use top-level ALTER TABLE statements'
          );
        }

        masked += ' '.repeat(delimiter.length);
        masked += [...body].map(maskCharacter).join('');

        if (closingIndex !== -1) {
          masked += ' '.repeat(delimiter.length);
        }

        index = closingIndex === -1 ? sql.length : closingIndex + delimiter.length;
        continue;
      }
    }

    if (sql[index] === '"') {
      masked += '"';
      index += 1;

      while (index < sql.length) {
        if (sql[index] === '"' && sql[index + 1] === '"') {
          masked += '""';
          index += 2;
        } else if (sql[index] === '"') {
          masked += '"';
          index += 1;
          break;
        } else {
          masked += sql[index] === ';' ? ' ' : sql[index];
          index += 1;
        }
      }
      continue;
    }

    masked += sql[index];
    index += 1;
  }

  return masked;
}

function executableSqlStatements(sql: string): string[] {
  return maskSqlNonCode(sql)
    .split(';')
    .map(statement => statement.trim())
    .filter(Boolean);
}

function publicTableName(reference: string): string | null {
  const parts = reference.replaceAll('"', '').toLowerCase().split('.');

  if (parts.length === 1) return parts[0];
  return parts[0] === 'public' ? parts[1] : null;
}

function deriveTableSecurityState(sources: MigrationSource[]): Map<string, TableSecurityState> {
  const states = new Map<string, TableSecurityState>();
  const tableReference = '(?:"?[a-z_][a-z0-9_]*"?\\.)?"?[a-z_][a-z0-9_]*"?';

  for (const source of sources) {
    for (const sql of executableSqlStatements(source.sql)) {
      const operations: Array<{ index: number; apply: () => void }> = [];

      const createPattern = new RegExp(
        `\\bcreate\\s+(?:unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?(${tableReference})`,
        'gi'
      );
      for (const match of sql.matchAll(createPattern)) {
        const table = publicTableName(match[1]);
        if (!table) continue;
        operations.push({
          index: match.index,
          apply: () => {
            if (!states.has(table)) {
              states.set(table, { rlsEnabled: false, rlsForced: false });
            }
          },
        });
      }

      const dropPattern = new RegExp(
        `\\bdrop\\s+table\\s+(?:if\\s+exists\\s+)?(${tableReference})`,
        'gi'
      );
      for (const match of sql.matchAll(dropPattern)) {
        const table = publicTableName(match[1]);
        if (!table) continue;
        operations.push({ index: match.index, apply: () => states.delete(table) });
      }

      const alterPattern = new RegExp(
        `\\balter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?(${tableReference})`,
        'gi'
      );
      // Bound each ALTER's action scan to its OWN statement. Scanning to the end
      // of the chunk lets a later table's ENABLE land on an earlier, unsecured
      // one — which would make rlsDisabledTables report a naked table as
      // protected, the exact false negative these invariants exist to prevent.
      //
      // Statements are normally split on `;` so two ALTERs rarely share a chunk,
      // but `maskSqlNonCode` masks semicolons inside dollar-quoted bodies and
      // quoted identifiers, and any such chunk would silently absorb the leak.
      // Measured before the fix: two ALTERs in one chunk returned [] where
      // ['unsecured'] was correct. Raised in review of #2045.
      const alterMatches = [...sql.matchAll(alterPattern)];
      for (const [position, match] of alterMatches.entries()) {
        const table = publicTableName(match[1]);
        if (!table) continue;
        const actionOffset = match.index + match[0].length;
        const nextAlterOffset = alterMatches[position + 1]?.index ?? sql.length;
        const actionPattern = /\b(enable|disable|force|no\s+force)\s+row\s+level\s+security\b/gi;

        for (const actionMatch of sql
          .slice(actionOffset, nextAlterOffset)
          .matchAll(actionPattern)) {
          const action = actionMatch[1].replace(/\s+/g, ' ').toLowerCase();
          operations.push({
            index: actionOffset + actionMatch.index,
            apply: () => {
              const state = states.get(table) ?? { rlsEnabled: false, rlsForced: false };
              if (action === 'enable') state.rlsEnabled = true;
              if (action === 'disable') state.rlsEnabled = false;
              if (action === 'force') state.rlsForced = true;
              if (action === 'no force') state.rlsForced = false;
              states.set(table, state);
            },
          });
        }
      }

      operations.sort((a, b) => a.index - b.index).forEach(operation => operation.apply());
    }
  }

  return states;
}

function unforcedRlsTables(sources: MigrationSource[]): string[] {
  return [...deriveTableSecurityState(sources)]
    .filter(([, state]) => state.rlsEnabled && !state.rlsForced)
    .map(([table]) => table)
    .sort();
}

// SA-2026-09-05-06. The invariant above is "enabled implies forced", which says
// nothing about a table that never enables RLS at all — such a table is simply
// invisible to it. ringside_containment and ringside_containment_audit spent
// five weeks in exactly that blind spot, and the 2026-07-31 audit's standing
// baseline ("RLS enabled AND forced on all 119 public tables") kept reading true
// because it was asserted rather than re-measured.
function rlsDisabledTables(sources: MigrationSource[]): string[] {
  return [...deriveTableSecurityState(sources)]
    .filter(([, state]) => !state.rlsEnabled)
    .map(([table]) => table)
    .sort();
}

function repositoryMigrations(): MigrationSource[] {
  return readdirSync(migrationsDir)
    .filter(file => file.endsWith('.sql'))
    .sort()
    .map(file => ({ name: file, sql: readFileSync(resolve(migrationsDir, file), 'utf8') }));
}

describe('FORCE RLS migration invariant', () => {
  it('detects a future public table that enables RLS without forcing it', () => {
    const sources = [
      {
        name: '001_future.sql',
        sql: `
          CREATE TABLE public.future_table (id uuid);
          ALTER TABLE public.future_table ENABLE ROW LEVEL SECURITY;
        `,
      },
    ];

    expect(unforcedRlsTables(sources)).toEqual(['future_table']);
  });

  it('accepts unqualified public tables that are subsequently forced', () => {
    const sources = [
      {
        name: '001_create.sql',
        sql: `
          CREATE TABLE IF NOT EXISTS later_forced (id uuid);
          ALTER TABLE later_forced ENABLE ROW LEVEL SECURITY;
        `,
      },
      {
        name: '002_force.sql',
        sql: 'ALTER TABLE public.later_forced FORCE ROW LEVEL SECURITY;',
      },
    ];

    expect(unforcedRlsTables(sources)).toEqual([]);
  });

  it('honors disable, no-force, and drop operations in statement order', () => {
    const sources = [
      {
        name: '001_state.sql',
        sql: `
          CREATE TABLE public.disabled_table (id uuid);
          ALTER TABLE public.disabled_table ENABLE ROW LEVEL SECURITY;
          ALTER TABLE public.disabled_table DISABLE ROW LEVEL SECURITY;
          CREATE TABLE public.no_force_table (id uuid);
          ALTER TABLE public.no_force_table ENABLE ROW LEVEL SECURITY;
          ALTER TABLE public.no_force_table FORCE ROW LEVEL SECURITY;
          ALTER TABLE public.no_force_table NO FORCE ROW LEVEL SECURITY;
          CREATE TABLE public.dropped_table (id uuid);
          ALTER TABLE public.dropped_table ENABLE ROW LEVEL SECURITY;
          DROP TABLE IF EXISTS public.dropped_table;
        `,
      },
    ];

    expect(unforcedRlsTables(sources)).toEqual(['no_force_table']);
  });

  it('ignores DDL text inside quoted and dollar-quoted function bodies', () => {
    const sources = [
      {
        name: '001_function_body.sql',
        sql: `
          CREATE TABLE public.real_table (id uuid);
          ALTER TABLE public.real_table ENABLE ROW LEVEL SECURITY;

          CREATE FUNCTION public.fake_force() RETURNS void
          LANGUAGE plpgsql
          AS $function$
          BEGIN
            EXECUTE 'ALTER TABLE public.real_table FORCE ROW LEVEL SECURITY;';
          END;
          $function$;
        `,
      },
    ];

    expect(unforcedRlsTables(sources)).toEqual(['real_table']);
  });

  it('rejects RLS operations inside executable anonymous DO blocks', () => {
    const sources = [
      {
        name: '001_do_block.sql',
        sql: `
          CREATE TABLE public.do_block_table (id uuid);
          DO $migration$
          BEGIN
            ALTER TABLE public.do_block_table ENABLE ROW LEVEL SECURITY;
          END;
          $migration$;
        `,
      },
    ];

    expect(() => unforcedRlsTables(sources)).toThrow(
      'RLS operations inside anonymous DO blocks are not supported'
    );
  });

  it('rejects unreachable RLS operations inside conditional DO branches', () => {
    const sources = [
      {
        name: '001_conditional_do_block.sql',
        sql: `
          CREATE TABLE public.conditional_do_table (id uuid);
          ALTER TABLE public.conditional_do_table ENABLE ROW LEVEL SECURITY;
          DO $$
          BEGIN
            IF false THEN
              ALTER TABLE public.conditional_do_table FORCE ROW LEVEL SECURITY;
            END IF;
          END;
          $$;
        `,
      },
    ];

    expect(() => unforcedRlsTables(sources)).toThrow(
      'RLS operations inside anonymous DO blocks are not supported'
    );
  });

  it('rejects dynamically executed RLS operations inside DO blocks', () => {
    const sources = [
      {
        name: '001_dynamic_do_block.sql',
        sql: `
          CREATE TABLE public.dynamic_do_table (id uuid);
          ALTER TABLE public.dynamic_do_table ENABLE ROW LEVEL SECURITY;
          DO $$
          BEGIN
            EXECUTE 'ALTER TABLE public.dynamic_do_table FORCE ROW LEVEL SECURITY';
          END;
          $$;
        `,
      },
    ];

    expect(() => unforcedRlsTables(sources)).toThrow(
      'RLS operations inside anonymous DO blocks are not supported'
    );
  });

  it('detects RLS operations in compound ALTER TABLE statements', () => {
    const sources = [
      {
        name: '001_compound_alter.sql',
        sql: `
          CREATE TABLE public.compound_table (id uuid);
          ALTER TABLE public.compound_table
            ADD COLUMN note text,
            ENABLE ROW LEVEL SECURITY;
        `,
      },
    ];

    expect(unforcedRlsTables(sources)).toEqual(['compound_table']);
  });

  it('does not treat comment markers inside string literals as comments', () => {
    const sources = [
      {
        name: '001_literal_comments.sql',
        sql: `
          CREATE TABLE public.literal_comment_table (id uuid);
          SELECT '-- still a string'; ALTER TABLE public.literal_comment_table ENABLE ROW LEVEL SECURITY;
          SELECT '/* still a string */';
        `,
      },
    ];

    expect(unforcedRlsTables(sources)).toEqual(['literal_comment_table']);
  });

  it('does not treat a standard-string backslash as a quote escape', () => {
    const sources = [
      {
        name: '001_standard_string.sql',
        sql: `
          CREATE TABLE public.standard_string_table (id uuid);
          SELECT '\\'; ALTER TABLE public.standard_string_table ENABLE ROW LEVEL SECURITY;
        `,
      },
    ];

    expect(unforcedRlsTables(sources)).toEqual(['standard_string_table']);
  });

  it('detects a future public table that never enables RLS at all', () => {
    const sources: MigrationSource[] = [
      {
        name: '999_never_enabled.sql',
        sql: `
          CREATE TABLE public.never_enabled (id uuid);
          CREATE TABLE public.properly_secured (id uuid);
          ALTER TABLE public.properly_secured ENABLE ROW LEVEL SECURITY;
          ALTER TABLE public.properly_secured FORCE ROW LEVEL SECURITY;
        `,
      },
    ];

    expect(rlsDisabledTables(sources)).toEqual(['never_enabled']);
  });

  it('does not let one statement chunk leak an RLS action between tables', () => {
    // Two ALTERs in one chunk — what a masked semicolon produces. Before the
    // scan was bounded, `unsecured` absorbed `secured`'s ENABLE and both
    // invariants reported the naked table as protected.
    const sources: MigrationSource[] = [
      {
        name: '999_leak.sql',
        sql: `
          CREATE TABLE public.unsecured (id uuid);
          CREATE TABLE public.secured (id uuid);
          ALTER TABLE public.unsecured ADD COLUMN note text
          ALTER TABLE public.secured ENABLE ROW LEVEL SECURITY;
        `,
      },
    ];

    expect(rlsDisabledTables(sources)).toEqual(['unsecured']);
    expect(unforcedRlsTables(sources)).toEqual(['secured']);
  });

  it('leaves no repository-owned public table with RLS disabled', () => {
    expect(rlsDisabledTables(repositoryMigrations())).toEqual([]);
  });

  it('leaves no repository-owned RLS-enabled public table unforced', () => {
    expect(unforcedRlsTables(repositoryMigrations())).toEqual([]);
  });

  it('uses the dedicated remediation migration for the four extant July 11 gaps and rollback', () => {
    const sql = readFileSync(remediationMigration, 'utf8');
    const tables = [
      'secretary_tasks',
      'club_premium_templates',
      'premium_generations',
      'login_attempts',
    ];

    for (const table of tables) {
      expect(sql).toContain(`ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`ALTER TABLE public.${table} NO FORCE ROW LEVEL SECURITY;`);
    }

    expect(sql).not.toContain('ALTER TABLE public.unified_ringside_overrides');
  });

  it('keeps the live verifier read-only and scoped to unforced public RLS tables', () => {
    const sql = readFileSync(liveVerifier, 'utf8').toLowerCase();

    expect(sql).toContain('from pg_catalog.pg_class');
    expect(sql).toContain('join pg_catalog.pg_namespace');
    expect(sql).toContain('relrowsecurity');
    expect(sql).toContain('not c.relforcerowsecurity');
    expect(sql).toContain("n.nspname = 'public'");
    expect(sql).not.toMatch(/\b(insert|update|delete|alter|drop|create)\b/);
  });
});
