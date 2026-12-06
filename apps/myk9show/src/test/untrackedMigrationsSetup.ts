import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { assertNoUntrackedMigrations } from './database/untrackedMigrations';

/**
 * MYK9-2797: setup file that runs the untracked-migration preflight for every
 * test file that reads `supabase/migrations/`, directly or through the shared
 * scanners, so the scratch-SQL failure names the file instead of surfacing as a
 * grant or ACL error. Other test files skip the git call entirely.
 */
const READS_MIGRATIONS = /migrations|migrationTextScanners|blanketRevokeInDoBlock/;

const testPath = expect.getState().testPath;
if (
  testPath &&
  !testPath.endsWith('untrackedMigrations.test.ts') &&
  READS_MIGRATIONS.test(readFileSync(testPath, 'utf8'))
) {
  assertNoUntrackedMigrations();
}
