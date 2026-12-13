/**
 * MYK9-3015: a first-in-first-out limiter. `run` starts the task once fewer than
 * `limit` tasks are in flight, so tasks start in the order they were queued.
 * One limiter per provider instance (one per device), never module scope.
 * `task` must not throw; callers catch their own errors so the queue always advances.
 */
export interface ConcurrencyLimiter {
  run<R>(task: () => Promise<R>): Promise<R>;
}

export function createConcurrencyLimiter(limit: number): ConcurrencyLimiter {
  const max = Math.max(1, limit);
  let active = 0;
  const waiting: Array<() => void> = [];

  // A finishing task hands its slot straight to the next waiter, so a new caller can never slip
  // in between the release and the waiter resuming and exceed the cap.
  const release = (): void => {
    const next = waiting.shift();
    if (next) next();
    else active--;
  };

  return {
    async run<R>(task: () => Promise<R>): Promise<R> {
      if (active >= max) await new Promise<void>(resolve => waiting.push(resolve));
      else active++;
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
}
