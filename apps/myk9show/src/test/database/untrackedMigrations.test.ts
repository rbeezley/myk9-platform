import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertNoUntrackedMigrations,
  listUntrackedMigrationFiles,
  readsMigrationsDirectory,
  untrackedMigrationMessage,
} from './untrackedMigrations';

const roots: string[] = [];

function gitAvailable(): boolean {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const hasGit = gitAvailable();

function git(cwd: string, ...args: string[]) {
  execFileSync('git', args, { cwd, stdio: 'ignore' });
}

/** A throwaway repo whose path holds a space, like the real one. */
function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'untracked migrations '));
  roots.push(root);
  git(root, 'init', '-q');
  const dir = join(root, 'supabase', 'migrations');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '20260101000000_tracked.sql'), 'select 1;\n');
  git(root, 'add', '.');
  git(root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  return { root, dir };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('untracked migration files', () => {
  it.skipIf(!hasGit)('names an untracked .sql and says what to do', () => {
    const { dir } = makeRepo();
    writeFileSync(join(dir, 'scratch.sql'), 'select 2;\n');
    expect(listUntrackedMigrationFiles(dir)).toEqual(['scratch.sql']);
    expect(() => assertNoUntrackedMigrations(dir)).toThrow(
      'untracked file scratch.sql in supabase/migrations: add it to git if it is a migration, or move it out.'
    );
  });

  it.skipIf(!hasGit)('passes once the file is staged or removed', () => {
    const { root, dir } = makeRepo();
    const file = join(dir, 'scratch.sql');
    writeFileSync(file, 'select 2;\n');
    git(root, 'add', 'supabase/migrations/scratch.sql');
    expect(() => assertNoUntrackedMigrations(dir)).not.toThrow();
    git(root, 'rm', '-q', '-f', 'supabase/migrations/scratch.sql');
    expect(() => assertNoUntrackedMigrations(dir)).not.toThrow();
  });

  it('skips when the directory is not in a git work tree', () => {
    const plain = mkdtempSync(join(tmpdir(), 'no git '));
    roots.push(plain);
    writeFileSync(join(plain, 'scratch.sql'), 'select 2;\n');
    expect(listUntrackedMigrationFiles(plain)).toEqual([]);
  });

  it('reports every file, one line each', () => {
    expect(untrackedMigrationMessage(['a.sql', 'b.sql']).split('\n')).toHaveLength(2);
  });

  it('finds no untracked files in the real migrations directory', () => {
    expect(() => assertNoUntrackedMigrations()).not.toThrow();
  });

  describe('readsMigrationsDirectory', () => {
    it('matches tests that name the migrations path or import a shared scanner', () => {
      expect(readsMigrationsDirectory("resolve(root, 'supabase/migrations')")).toBe(true);
      expect(readsMigrationsDirectory("join(cwd, '..', 'supabase', 'migrations')")).toBe(true);
      expect(readsMigrationsDirectory("import { x } from './migrationTextScanners';")).toBe(true);
      expect(readsMigrationsDirectory("import { y } from './blanketRevokeInDoBlock';")).toBe(true);
    });

    it('ignores comments and unrelated tests that only say "migrations"', () => {
      expect(
        readsMigrationsDirectory("// reads supabase/migrations\nit('persist migrations', () => {})")
      ).toBe(false);
      expect(readsMigrationsDirectory('/* supabase/migrations */\nconst migrations = [];')).toBe(
        false
      );
    });
  });
});
