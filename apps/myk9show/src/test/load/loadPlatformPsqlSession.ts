import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';

/**
 * One long-lived psql connection for the 2 s connection probe (MYK9-3258).
 *
 * The probe used to start a new psql, and so a new TLS session, password
 * exchange and server backend, every 2 s. On a saturated Micro instance that
 * start-up is the expensive part: in the Dec 19 Micro run (50523484913) Postgres
 * logged "could not accept SSL connection" and pg_cron "job startup timeout"
 * while 131 of 376 probes went missing. A session keeps one backend for the
 * whole window, so each probe is only the small pg_stat_activity read, and the
 * sampler's own footprint stays one steady connection.
 *
 * Queries run one at a time. Each is followed by `\echo <marker>` so the reply
 * ends at a known line. A deadline kills the process; the next query starts a
 * fresh one. psql runs with ON_ERROR_STOP, so a failed statement also ends it.
 */

export interface PsqlCommandSpec {
  args: readonly string[];
  env: NodeJS.ProcessEnv;
}

export class PsqlSessionError extends Error {
  constructor(
    readonly kind: 'timeout' | 'error',
    message: string
  ) {
    super(message);
  }
}

export interface PsqlSession {
  query(sql: string): Promise<string>;
  close(): void;
}

const STDERR_EXCERPT_CHARS = 200;

export function openPsqlSession(
  command: PsqlCommandSpec,
  options: { timeoutMs: number; statementTimeoutMs: number }
): PsqlSession {
  let child: ChildProcess | undefined;
  let stdout = '';
  let stderr = '';
  let sequence = 0;
  let pending:
    { marker: string; resolve: (text: string) => void; reject: (error: Error) => void } | undefined;
  let closed = false;

  const fail = (error: PsqlSessionError) => {
    const waiting = pending;
    pending = undefined;
    waiting?.reject(error);
  };

  const discard = (target: ChildProcess | undefined) => {
    if (!target) return;
    if (child === target) child = undefined;
    target.stdout?.removeAllListeners('data');
    target.stderr?.removeAllListeners('data');
    if (target.exitCode === null && target.signalCode === null) target.kill('SIGKILL');
  };

  const start = (): ChildProcess => {
    stdout = '';
    stderr = '';
    const started = spawn('psql', [...command.args, '--quiet'], {
      env: command.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    started.stdout?.setEncoding('utf8');
    started.stderr?.setEncoding('utf8');
    started.stdout?.on('data', (chunk: string) => {
      if (child !== started) return;
      stdout += chunk;
      if (!pending) return;
      const end = markerEnd(stdout, pending.marker);
      if (end === undefined) return;
      const text = stdout.slice(0, end.start);
      stdout = stdout.slice(end.after);
      const done = pending;
      pending = undefined;
      done.resolve(text);
    });
    started.stderr?.on('data', (chunk: string) => {
      if (child === started && stderr.length < 4 * STDERR_EXCERPT_CHARS) stderr += chunk;
    });
    const ended = (reason: string) => {
      if (child !== started) return;
      child = undefined;
      fail(new PsqlSessionError('error', `psql session ended (${reason})${stderrExcerpt(stderr)}`));
    };
    started.on('error', () => ended('could not start'));
    started.on('exit', (code, signal) =>
      ended(signal ? `killed by ${signal}` : `exit status ${code ?? 'unknown'}`)
    );
    // A broken pipe on write surfaces as an exit; never as an unhandled error.
    started.stdin?.on('error', () => undefined);
    started.stdin?.write(`SET statement_timeout = ${options.statementTimeoutMs};\n`);
    return started;
  };

  return {
    query(sql: string): Promise<string> {
      if (closed) return Promise.reject(new PsqlSessionError('error', 'psql session closed'));
      if (pending) {
        return Promise.reject(new PsqlSessionError('error', 'psql session is busy'));
      }
      child ??= start();
      const target = child;
      sequence += 1;
      // A random part, so no query output can end a reply early.
      const marker = `__myk9_probe_done_${sequence}_${randomUUID().replaceAll('-', '')}__`;
      stderr = '';
      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          fail(
            new PsqlSessionError('timeout', `psql session query exceeded ${options.timeoutMs} ms`)
          );
          // The backend may still be busy with this statement: start over clean.
          discard(target);
        }, options.timeoutMs);
        pending = {
          marker,
          resolve: text => {
            clearTimeout(timer);
            resolve(text);
          },
          reject: error => {
            clearTimeout(timer);
            reject(error);
          },
        };
        target.stdin?.write(`${sql.trim().replace(/;?$/, ';')}\n\\echo ${marker}\n`);
      });
    },
    close() {
      closed = true;
      fail(new PsqlSessionError('error', 'psql session closed'));
      discard(child);
    },
  };
}

function markerEnd(text: string, marker: string): { start: number; after: number } | undefined {
  const atStart = text.startsWith(`${marker}\n`) ? 0 : undefined;
  const inside = text.indexOf(`\n${marker}\n`);
  if (atStart !== undefined) return { start: 0, after: marker.length + 1 };
  if (inside < 0) return undefined;
  return { start: inside + 1, after: inside + marker.length + 2 };
}

/** First stderr line with connection strings and passwords removed, bounded. */
function stderrExcerpt(stderr: string): string {
  const line = stderr.split(/\r?\n/).find(candidate => candidate.trim()) ?? '';
  const excerpt = line
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')
    .replace(/password\s*=\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\S+)/gi, 'password=<redacted>')
    .trim()
    .slice(0, STDERR_EXCERPT_CHARS);
  return excerpt ? `: ${excerpt}` : '';
}
