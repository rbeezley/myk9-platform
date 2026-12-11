import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SQL_DIR = join(dirname(fileURLToPath(import.meta.url)), 'sql');

/** The clips' view of the database: psql against the job's own stack, nothing else. */
export interface ClipDb {
  /** Runs sql/<file> with psql variables (`-v name=value`). */
  runSql(file: string, vars?: Record<string, string>): void;
  /** The first column of the first row, or '' when the query returns none. */
  scalar(sql: string): string;
  /** The rows of a public table matching `where`, as found, for restore() to put back. */
  snapshot(table: string, where: string): TableSnapshot;
  /** Replaces each snapshot's rows with the rows it took: edits, removals and rows the clip added. */
  restore(...snapshots: TableSnapshot[]): void;
}

export interface TableSnapshot {
  table: string;
  where: string;
  json: string;
}

/** Throws unless the URL is this machine's: the reset files delete and rewrite rows. */
export function localDbUrl(url: string | undefined): string {
  if (!url) throw new Error('SUPABASE_DB_URL is not set');
  const host = new URL(url).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Refusing ${host}: the walkthrough clips reset rows, throwaway databases only`);
  }
  return url;
}

export function openClipDb(url: string | undefined = process.env.SUPABASE_DB_URL): ClipDb {
  const dbUrl = localDbUrl(url);
  const scalar = (sql: string) =>
    execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql], {
      maxBuffer: 256 * 1024 * 1024,
    })
      .toString()
      .trim();
  return {
    runSql(file, vars = {}) {
      const args = Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]);
      execFileSync(
        'psql',
        [dbUrl, '-v', 'ON_ERROR_STOP=1', '-q', ...args, '-f', join(SQL_DIR, file)],
        {
          stdio: ['ignore', 'ignore', 'inherit'],
        }
      );
    },
    scalar,
    snapshot(table, where) {
      const json = scalar(
        `SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM public.${table} t WHERE ${where}`
      );
      return { table, where, json };
    },
    restore(...snapshots) {
      // The rows go in through stdin: a whole show's entries are far past an argument's size limit.
      const statements = snapshots.map(
        ({ table, where, json }) =>
          `DELETE FROM public.${table} WHERE ${where};\n` +
          `INSERT INTO public.${table} SELECT * FROM jsonb_populate_recordset(NULL::public.${table}, $walk$${json}$walk$::jsonb);`
      );
      execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-q'], {
        input: `BEGIN;\nSET LOCAL session_replication_role = replica;\n${statements.join('\n')}\nCOMMIT;\n`,
        stdio: ['pipe', 'ignore', 'inherit'],
      });
    },
  };
}
