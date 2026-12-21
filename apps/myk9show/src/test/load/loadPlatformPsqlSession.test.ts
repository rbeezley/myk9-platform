import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPsqlSession, PsqlSessionError } from './loadPlatformPsqlSession';

const psql = vi.hoisted(() => vi.fn());
const spawned = vi.hoisted(() => ({ count: 0 }));
vi.mock('node:child_process', async () => {
  const { fakePsqlSessionSpawn } = await import('./loadPlatformPsqlSession.fake');
  const fake = fakePsqlSessionSpawn(psql);
  const spawn = (...args: Parameters<typeof fake>) => {
    spawned.count += 1;
    return fake(...args);
  };
  return { spawn, default: { spawn } };
});

const command = { args: ['--host', 'db.example', '-At'], env: { PGPASSWORD: 'secret' } };

describe('held psql session for connection probes (MYK9-3258)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    spawned.count = 0;
  });

  it('answers many probes over one process, each ending at its marker', async () => {
    psql.mockResolvedValueOnce({ stdout: '7|1|0' }).mockResolvedValueOnce({ stdout: '8|2|0\n' });
    const session = openPsqlSession(command, { timeoutMs: 1_000, statementTimeoutMs: 10_000 });

    await expect(session.query('SELECT 1')).resolves.toBe('7|1|0\n');
    await expect(session.query('SELECT 2;')).resolves.toBe('8|2|0\n');
    expect(spawned.count).toBe(1);
    expect(psql.mock.calls.map(call => call[1].at(-1))).toEqual(['SELECT 1;', 'SELECT 2;']);
    expect(psql.mock.calls[0][1]).toContain('--quiet');
    session.close();
  });

  it('times out a stuck probe, kills the process and starts fresh next time', async () => {
    vi.useFakeTimers();
    psql
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockResolvedValueOnce({ stdout: '3' });
    const session = openPsqlSession(command, { timeoutMs: 15_000, statementTimeoutMs: 10_000 });

    const stuck = session.query('SELECT 1').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(15_000);
    const error = await stuck;
    expect(error).toBeInstanceOf(PsqlSessionError);
    expect((error as PsqlSessionError).kind).toBe('timeout');

    await expect(session.query('SELECT 1')).resolves.toBe('3\n');
    expect(spawned.count).toBe(2);
    session.close();
  });

  it('reports a failed statement as an error with a redacted stderr line, then recovers', async () => {
    psql
      .mockRejectedValueOnce(
        Object.assign(new Error('raw'), {
          stderr: 'FATAL: password=hunter2 for postgresql://u:p@db.example/x\n',
        })
      )
      .mockResolvedValueOnce({ stdout: '4' });
    const session = openPsqlSession(command, { timeoutMs: 1_000, statementTimeoutMs: 10_000 });

    const error = await session.query('SELECT 1').catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(PsqlSessionError);
    expect((error as PsqlSessionError).kind).toBe('error');
    expect((error as Error).message).toContain('exit status 3');
    expect((error as Error).message).not.toContain('hunter2');
    expect((error as Error).message).not.toContain('postgresql://');

    await expect(session.query('SELECT 1')).resolves.toBe('4\n');
    session.close();
  });

  it('refuses a second probe while one is running, and every probe after close', async () => {
    let release: (value: { stdout: string }) => void = () => {};
    psql.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    const session = openPsqlSession(command, { timeoutMs: 1_000, statementTimeoutMs: 10_000 });
    const first = session.query('SELECT 1');
    await expect(session.query('SELECT 2')).rejects.toThrow('busy');
    release({ stdout: '1' });
    await expect(first).resolves.toBe('1\n');
    session.close();
    await expect(session.query('SELECT 3')).rejects.toThrow('closed');
  });
});
