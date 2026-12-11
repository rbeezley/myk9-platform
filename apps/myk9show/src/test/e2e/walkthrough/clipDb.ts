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
  };
}
