import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { resolve } from 'node:path';
import { assertNoUntrackedMigrations } from './database/untrackedMigrations';

/**
 * MYK9-2797: the first time a test file lists `supabase/migrations/`, run the
 * untracked-file preflight, so scratch SQL fails with a message naming the file
 * instead of a grant or ACL error. It hooks the read itself rather than guessing
 * from test source text, so every reader is covered (relative paths, shared
 * scanners) and tests that never read the directory never run git.
 */
const migrationsDir = resolve(__dirname, '../../../../supabase/migrations');
const originalReaddirSync = fs.readdirSync;
let checked = false;

function isMigrationsDir(target: unknown): boolean {
  return typeof target === 'string' && resolve(target) === migrationsDir;
}

fs.readdirSync = function readdirSyncWithPreflight(
  ...args: Parameters<typeof fs.readdirSync>
): ReturnType<typeof fs.readdirSync> {
  if (!checked && isMigrationsDir(args[0])) {
    assertNoUntrackedMigrations(migrationsDir);
    checked = true;
  }
  return originalReaddirSync.apply(fs, args);
} as typeof fs.readdirSync;
syncBuiltinESMExports();
