import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const MIGRATIONS_DIR = resolve(__dirname, '../../../../../supabase/migrations');

/**
 * Names of files in `supabase/migrations/` that git does not know about yet.
 * Staged files count as tracked (`--others` skips the index).
 *
 * Git runs through an argument array: the repo path holds a space. When git is
 * missing or the directory is not in a work tree (a tarball checkout), this
 * SKIPS and returns [] rather than failing, since no one can add the file to git
 * there anyway.
 */
export function listUntrackedMigrationFiles(dir: string = MIGRATIONS_DIR): string[] {
  let output: string;
  try {
    output = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', '.'], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return [];
  }
  return output.split('\0').filter(name => name.length > 0);
}

export function untrackedMigrationMessage(names: string[]): string {
  return names
    .map(
      name =>
        `untracked file ${name} in supabase/migrations: add it to git if it is a migration, or move it out.`
    )
    .join('\n');
}

/**
 * Call before parsing the migrations directory. Fails first, naming the file,
 * instead of letting a scratch .sql surface as a confusing grant or ACL error.
 */
export function assertNoUntrackedMigrations(dir: string = MIGRATIONS_DIR): void {
  const untracked = listUntrackedMigrationFiles(dir);
  if (untracked.length > 0) {
    throw new Error(untrackedMigrationMessage(untracked));
  }
}

const MIGRATIONS_PATH = /supabase\/migrations|supabase['"`]\s*,\s*['"`]migrations/;
const MIGRATION_HELPER_IMPORT =
  /from\s+['"][^'"]*(migrationTextScanners|blanketRevokeInDoBlock)['"]/;

/**
 * True when a test file's CODE (comments stripped) names the migrations path or
 * imports a shared scanner that does. A comment or an unrelated test that only
 * says "migrations" (a store migration, say) does not count.
 */
export function readsMigrationsDirectory(source: string): boolean {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return MIGRATIONS_PATH.test(code) || MIGRATION_HELPER_IMPORT.test(code);
}
