/**
 * One read of this device's stores at a time, shared by everyone asking (MYK9-3727). With a
 * large unsent queue a read takes a while, and every save asks several screens to read again.
 *
 * A caller never gets an answer from a read that started before it asked: while one is running,
 * later callers share the next one. A read stuck longer than `staleAfterMs` is left behind.
 */
export function shareNextRead<T>(read: () => Promise<T>, staleAfterMs = 10_000): () => Promise<T> {
  let running: { promise: Promise<T>; startedAt: number } | null = null;
  let queued: Promise<T> | null = null;

  const start = (): Promise<T> => {
    const promise = read();
    const current = { promise, startedAt: Date.now() };
    running = current;
    const clear = () => {
      if (running === current) running = null;
    };
    promise.then(clear, clear);
    return promise;
  };

  return () => {
    if (!running || Date.now() - running.startedAt >= staleAfterMs) {
      // Whoever queued behind a stuck read stays with it; later callers must not join them.
      queued = null;
      return start();
    }
    queued ??= running.promise
      .catch(() => undefined)
      .then(() => {
        queued = null;
        return start();
      });
    return queued;
  };
}
