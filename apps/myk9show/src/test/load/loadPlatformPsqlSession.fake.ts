import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';

type PsqlMock = (
  file: string,
  args: string[],
  options: Record<string, unknown>
) => Promise<{ stdout: string }>;

/**
 * A stand-in for `spawn('psql', ...)` in sampler tests: each statement the held
 * session sends is answered by the same mock that answers one-shot psql calls,
 * as `psql(file, [...args, '--command', sql])`, so tests keep one answer table.
 * A rejected answer ends the process, as ON_ERROR_STOP does.
 */
export function fakePsqlSessionSpawn(psql: PsqlMock) {
  return (file: string, args: readonly string[], options: { env?: NodeJS.ProcessEnv } = {}) => {
    const child = new EventEmitter() as EventEmitter & {
      stdin: Writable;
      stdout: PassThrough;
      stderr: PassThrough;
      exitCode: number | null;
      signalCode: string | null;
      kill: (signal?: string) => boolean;
    };
    let input = '';
    let queue = Promise.resolve();
    child.exitCode = null;
    child.signalCode = null;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    const exit = (code: number | null, signal: string | null) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.exitCode = code;
      child.signalCode = signal;
      child.emit('exit', code, signal);
    };
    child.kill = (signal = 'SIGTERM') => {
      exit(null, signal);
      return true;
    };
    child.stdin = new Writable({
      write(chunk, _encoding, callback) {
        input += String(chunk);
        for (;;) {
          const match = input.match(/\\echo (\S+)\n/);
          if (!match || match.index === undefined) break;
          const sql = input
            .slice(0, match.index)
            .replace(/^SET statement_timeout = \d+;\n/, '')
            .trim();
          const marker = match[1];
          input = input.slice(match.index + match[0].length);
          queue = queue.then(async () => {
            if (child.exitCode !== null || child.signalCode !== null) return;
            try {
              const { stdout } = await psql(file, [...args, '--command', sql], {
                env: options.env,
                // Marks a statement sent over the held session, not a one-shot psql.
                session: true,
              });
              if (child.exitCode !== null || child.signalCode !== null) return;
              const text = stdout && !stdout.endsWith('\n') ? `${stdout}\n` : stdout;
              child.stdout.write(`${text}${marker}\n`);
            } catch (error) {
              const stderr = (error as { stderr?: unknown })?.stderr;
              if (typeof stderr === 'string') child.stderr.write(stderr);
              exit(3, null);
            }
          });
        }
        callback();
      },
    });
    return child;
  };
}
