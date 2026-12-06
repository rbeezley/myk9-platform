import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BLANKET_REVOKE_FIX, findBlanketRevokesInDoBlocks } from './blanketRevokeInDoBlock';

const MIGRATIONS_DIR = resolve(__dirname, '../../../../../supabase/migrations');

const FIXTURE_FILE = '20261206120001_blanket_revoke_fixture.sql';

describe('blanket REVOKE inside a DO block', () => {
  it('rejects a blanket revoke run through EXECUTE inside a DO block, naming the file and the fix', () => {
    const violations = findBlanketRevokesInDoBlocks([
      {
        filename: FIXTURE_FILE,
        sql: `
          DO $$
          BEGIN
            IF current_setting('server_version_num')::int >= 150000 THEN
              EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon';
            END IF;
          END $$;
          GRANT SELECT (id, name) ON public.classes TO anon;
        `,
      },
    ]);

    expect(violations).toEqual([`${FIXTURE_FILE}: ${BLANKET_REVOKE_FIX}`]);
    expect(violations[0]).toContain('plain statement before the grants');
  });

  it('rejects the same revoke written directly in a tagged DO block body', () => {
    const violations = findBlanketRevokesInDoBlocks([
      {
        filename: FIXTURE_FILE,
        sql: `
          DO LANGUAGE plpgsql $guard$
          BEGIN
            REVOKE SELECT ON ALL TABLES IN SCHEMA public FROM anon, PUBLIC;
          END
          $guard$;
        `,
      },
    ]);

    expect(violations).toEqual([`${FIXTURE_FILE}: ${BLANKET_REVOKE_FIX}`]);
  });

  it.each([
    [
      'adjacent string literals',
      `EXECUTE 'REVOKE ALL ON ALL TABLES'\n                    ' IN SCHEMA public FROM anon';`,
    ],
    [
      '|| concatenated literals',
      `EXECUTE 'REVOKE ALL ON ALL TABLES ' || 'IN SCHEMA public FROM anon';`,
    ],
  ])('rejects a blanket revoke split across %s', (_form, execute) => {
    const violations = findBlanketRevokesInDoBlocks([
      { filename: FIXTURE_FILE, sql: `DO $$ BEGIN ${execute} END $$;` },
    ]);

    expect(violations).toEqual([`${FIXTURE_FILE}: ${BLANKET_REVOKE_FIX}`]);
  });

  it('accepts the same revoke as a plain statement before the grants', () => {
    const violations = findBlanketRevokesInDoBlocks([
      {
        filename: FIXTURE_FILE,
        sql: `
          REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
          GRANT SELECT (id, name) ON public.classes TO anon;
          DO $$
          BEGIN
            EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon';
          END $$;
        `,
      },
    ]);

    expect(violations).toEqual([]);
  });

  it('does not read a DO block, a plain revoke and a later schema-wide grant as one revoke', () => {
    const violations = findBlanketRevokesInDoBlocks([
      {
        filename: FIXTURE_FILE,
        sql: `
          DO $$ BEGIN EXECUTE 'REVOKE ALL ON public.entries FROM anon; GRANT USAGE ON ALL TABLES IN SCHEMA public TO anon'; END $$;
          -- DO $$ BEGIN EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon'; END $$;
        `,
      },
    ]);

    expect(violations).toEqual([]);
  });

  it('finds no blanket revoke inside a DO block in any migration', () => {
    const migrations = readdirSync(MIGRATIONS_DIR)
      .filter(filename => filename.endsWith('.sql'))
      .sort()
      .map(filename => ({
        filename,
        sql: readFileSync(resolve(MIGRATIONS_DIR, filename), 'utf8'),
      }));

    expect(migrations.length).toBeGreaterThan(0);
    expect(findBlanketRevokesInDoBlocks(migrations)).toEqual([]);
  });
});
