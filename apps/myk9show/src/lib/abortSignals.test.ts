import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { anySignal, timeoutSignal } from './abortSignals';

/** Safari before 16 has no `AbortSignal.timeout`; before 17.4, no `AbortSignal.any`. */
function removeStatic(name: 'timeout' | 'any') {
  const original = Object.getOwnPropertyDescriptor(AbortSignal, name);
  Object.defineProperty(AbortSignal, name, { configurable: true, value: undefined });
  return () => {
    if (original) Object.defineProperty(AbortSignal, name, original);
  };
}

describe('abort signals on browsers without the native helpers', () => {
  let restore: Array<() => void> = [];

  beforeEach(() => {
    vi.useFakeTimers();
    restore = [removeStatic('timeout'), removeStatic('any')];
  });

  afterEach(() => {
    restore.forEach(undo => undo());
    vi.useRealTimers();
  });

  it('timeoutSignal aborts with a TimeoutError after the delay', () => {
    const signal = timeoutSignal(1_000);
    vi.advanceTimersByTime(999);
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signal.aborted).toBe(true);
    expect((signal.reason as DOMException).name).toBe('TimeoutError');
  });

  it('anySignal follows whichever source aborts first, keeping its reason', () => {
    const first = new AbortController();
    const second = new AbortController();
    const combined = anySignal([first.signal, second.signal]);
    expect(combined.aborted).toBe(false);

    second.abort('second');
    first.abort('first');

    expect(combined.aborted).toBe(true);
    expect(combined.reason).toBe('second');
  });

  it('anySignal is already aborted when a source is', () => {
    const controller = new AbortController();
    controller.abort('done');
    const combined = anySignal([new AbortController().signal, controller.signal]);
    expect(combined.aborted).toBe(true);
    expect(combined.reason).toBe('done');
  });
});
