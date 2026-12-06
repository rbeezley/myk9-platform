/**
 * MYK9-2796: guard for the retired `grant-contract-splitter` lesson (PR for MYK9-2796).
 *
 * `anonEntriesGrantContract.test.ts` replays every migration to fold anon's grants,
 * and its statement splitter lifts `EXECUTE '...'` payloads out of `DO` blocks and
 * places them at the END of the file. A blanket `REVOKE ... ON ALL TABLES IN SCHEMA`
 * written inside a `DO` block therefore reads as running last and wiping every
 * column allowlist, although Postgres runs it in place. The author then sees a
 * confusing grant failure with no pointer to the cause.
 *
 * This check names the file and the fix instead.
 */

export interface MigrationSource {
  filename: string;
  sql: string;
}

export const BLANKET_REVOKE_FIX =
  'write this blanket REVOKE ... ON ALL TABLES IN SCHEMA as a plain statement before the grants it precedes, not inside a DO block';

/** A `DO` block body: `DO $$ ... $$`, `DO $tag$ ... $tag$`, or `DO LANGUAGE plpgsql $$ ... $$`. */
const DO_BLOCK = /\bDO\s+(?:LANGUAGE\s+\w+\s+)?(\$[A-Za-z0-9_]*\$)([\s\S]*?)\1/gi;

/** One statement's worth of blanket revoke; `[^;]` keeps it from running into the next statement. */
const BLANKET_REVOKE = /\bREVOKE\b[^;]*?\bON\s+ALL\s+TABLES\s+IN\s+SCHEMA\b/i;

/**
 * Join string literals that are adjacent (`'a' 'b'`, which Postgres concatenates when
 * a newline separates them) or `||`-joined, so a revoke split across literals still
 * reads as one statement. `''` (an escaped quote) has no whitespace and is untouched.
 */
function joinAdjacentLiterals(body: string): string {
  return body.replace(/'\s*\|\|\s*'/g, '').replace(/'\s+'/g, ' ');
}

/** One message per migration that holds a blanket revoke inside a `DO` block. */
export function findBlanketRevokesInDoBlocks(migrations: readonly MigrationSource[]): string[] {
  const violations: string[] = [];
  for (const { filename, sql } of migrations) {
    const withoutLineComments = sql.replace(/--[^\n]*/g, '');
    for (const block of withoutLineComments.matchAll(DO_BLOCK)) {
      if (BLANKET_REVOKE.test(joinAdjacentLiterals(block[2]))) {
        violations.push(`${filename}: ${BLANKET_REVOKE_FIX}`);
        break;
      }
    }
  }
  return violations;
}
