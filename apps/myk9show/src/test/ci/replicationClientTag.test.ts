import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3224: every read in services/replication goes through `./supabaseBackground`, which tags it
 * `background` for the request scheduler. Importing the plain client there would put a sync read in
 * the screen lane, so a new file must use the tagged client (or be listed here with a reason).
 */
const ALLOWED_PLAIN_CLIENT = new Set([
  'supabaseBackground.ts', // the wrapper itself
  'sharedMutationManager.ts', // writes and the session-bound client, never queued as reads
]);

describe('replication reads use the tagged client', () => {
  it('no replication source file imports the plain Supabase client', () => {
    const dir = join(__dirname, '../../services/replication');
    const offenders = readdirSync(dir)
      .filter(name => name.endsWith('.ts') && !name.includes('.test.'))
      .filter(name => !ALLOWED_PLAIN_CLIENT.has(name))
      .filter(name =>
        /from\s+['"][^'"]*(supabaseClient|lib\/supabase)['"]|import\(\s*['"][^'"]*(supabaseClient|lib\/supabase)['"]\s*\)/.test(
          readFileSync(join(dir, name), 'utf8')
        )
      );
    expect(offenders).toEqual([]);
  });
});
