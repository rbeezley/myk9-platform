import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createReadDeadlineFetch,
  isReadDeadlineTimeout,
} from '@/services/database/readDeadlineFetch';
import { startAtShowSyncRun } from '@/features/at-show/atShowSyncRun';
import { installOldSafariFallbacks } from './oldSafariFallbacks';

type Restore = () => void;

function override(target: object, name: string, value?: unknown): Restore {
  const original = Object.getOwnPropertyDescriptor(target, name);
  if (value === undefined) Reflect.deleteProperty(target, name);
  else Object.defineProperty(target, name, { configurable: true, writable: true, value });
  return () => {
    if (original) Object.defineProperty(target, name, original);
    else Reflect.deleteProperty(target, name);
  };
}

/** What Safari 14.1 to 15.3 has: `abort()` drops its reason and the newer APIs are missing. */
function pretendOldSafari(): Restore[] {
  const abort = AbortController.prototype.abort;
  return [
    override(AbortSignal.prototype, 'reason'),
    override(AbortController.prototype, 'abort', function (this: AbortController) {
      abort.call(this);
    }),
    override(Array.prototype, 'at'),
    override(String.prototype, 'at'),
    override(Array.prototype, 'findLast'),
    override(Object, 'hasOwn'),
    override(Object.getPrototypeOf(crypto) as object, 'randomUUID'),
    override(crypto, 'randomUUID'),
  ];
}

/** Old `fetch`: rejects with a bare AbortError whatever the signal's reason is. */
const bareAbort = () => new DOMException('The operation was aborted.', 'AbortError');
const whenAborted = <T>(signal: AbortSignal): Promise<T> =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(bareAbort())));

const READ = 'https://x.supabase.co/rest/v1/entries';
const DEADLINE = 30_000;

describe('old Safari fallbacks', () => {
  let restore: Restore[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    restore = pretendOldSafari();
    installOldSafariFallbacks();
  });

  afterEach(() => {
    restore.reverse().forEach(undo => undo());
    vi.useRealTimers();
  });

  it('keeps the abort reason, visible to listeners, and does not replace it', () => {
    const controller = new AbortController();
    let seen: unknown;
    controller.signal.addEventListener('abort', () => (seen = controller.signal.reason));
    controller.abort('first');
    controller.abort('second');
    expect(seen).toBe('first');
    expect(controller.signal.reason).toBe('first');

    const plain = new AbortController();
    plain.abort();
    expect((plain.signal.reason as DOMException).name).toBe('AbortError');
  });

  it('reports a stalled read as the deadline, not a cancellation', async () => {
    const fetch = createReadDeadlineFetch((_, init) => whenAborted(init!.signal!), DEADLINE);
    const failed = fetch(READ).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(DEADLINE);
    expect(isReadDeadlineTimeout(await failed)).toBe(true);
  });

  it('reports a stalled body as the deadline', async () => {
    const fetch = createReadDeadlineFetch(
      async (_, init) =>
        ({ status: 200, text: () => whenAborted<string>(init!.signal!) }) as Response,
      DEADLINE
    );
    const res = await fetch(READ);
    const failed = res.text().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(DEADLINE);
    expect(isReadDeadlineTimeout(await failed)).toBe(true);
  });

  it('keeps a caller cancellation as a cancellation', async () => {
    const fetch = createReadDeadlineFetch((_, init) => whenAborted(init!.signal!), DEADLINE);
    const caller = new AbortController();
    const failed = fetch(READ, { signal: caller.signal }).catch((error: unknown) => error);
    caller.abort();
    expect(((await failed) as DOMException).name).toBe('AbortError');
  });

  it('rejects an aborted show download with its own error', async () => {
    const never = new Promise<never>(() => undefined);
    const run = startAtShowSyncRun('show-1', false, never);
    const failed = run.operation.catch((error: unknown) => error);
    run.abort(new Error('The show data download timed out.'));
    expect(await failed).toEqual(new Error('The show data download timed out.'));
  });

  it('adds the missing 15.4 methods', () => {
    expect(crypto.randomUUID()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect([1, 2, 3].at(-1)).toBe(3);
    expect([1, 2, 3].at(0)).toBe(1);
    expect([1].at(5)).toBeUndefined();
    expect('abc'.at(-1)).toBe('c');
    const list = [1, 2, 3] as unknown as { findLast(test: (n: number) => boolean): number };
    expect(list.findLast(n => n < 3)).toBe(2);
    expect(Object.hasOwn({ a: 1 }, 'a')).toBe(true);
    expect(Object.hasOwn({ a: 1 }, 'toString')).toBe(false);
    expect(Object.keys([])).toEqual([]);
  });
});
