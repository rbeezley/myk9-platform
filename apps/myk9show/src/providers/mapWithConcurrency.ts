/**
 * MYK9-3015: run `task` over `items` with at most `limit` in flight at once.
 * Tasks start in input order and results keep input order. `task` must not
 * throw; the sync pass wraps every table download in its own try/catch, so one
 * failing table never stops the queue behind it.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]!, index);
    }
  };
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker);
  await Promise.all(workers);
  return results;
}
