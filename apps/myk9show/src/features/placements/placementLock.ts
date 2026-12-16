/**
 * One placement change at a time per show: an online coin flip and the reconnect pass both
 * write the same classes' orders to the server, so they run one after the other.
 */
const tails = new Map<string, Promise<unknown>>();

export function withPlacementLock<T>(showId: string, task: () => Promise<T>): Promise<T> {
  const previous = tails.get(showId) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.catch(() => undefined);
  tails.set(showId, tail);
  void tail.then(() => {
    if (tails.get(showId) === tail) tails.delete(showId);
  });
  return run;
}
