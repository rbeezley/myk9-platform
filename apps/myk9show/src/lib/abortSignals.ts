/**
 * The only place app code may call `AbortSignal.timeout` (Safari 16) or
 * `AbortSignal.any` (Safari 17.4): the build still targets Safari 14.1, where
 * they are missing and calling them throws (MYK9-3540). Lint enforces this.
 *
 * Before Safari 15.4 `abort()` ignores its reason, so a fallback signal there
 * aborts with a plain `AbortError` and no `signal.reason`.
 */

/** A signal that aborts with a `TimeoutError` after `ms`. */
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), ms);
  return controller.signal;
}

/** Aborts with the reason of the first of `signals` to abort. */
export function anySignal(signals: readonly AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([...signals]);
  const controller = new AbortController();
  const aborted = signals.find(signal => signal.aborted);
  if (aborted) {
    controller.abort(aborted.reason);
    return controller.signal;
  }
  const listeners = signals.map(signal => {
    const onAbort = () => {
      listeners.forEach(([other, listener]) => other.removeEventListener('abort', listener));
      controller.abort(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    return [signal, onAbort] as const;
  });
  return controller.signal;
}
