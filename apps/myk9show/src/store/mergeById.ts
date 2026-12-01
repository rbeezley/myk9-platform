/**
 * Index rows by id for O(1) lookup. The FIRST row with a given id wins, matching
 * `Array.find`, so a (pathological) duplicate id in `rows` cannot change a merge result.
 */
export function indexById<T extends { id: string }>(rows: readonly T[]): Map<string, T> {
  const byId = new Map<string, T>();
  for (const row of rows) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }
  return byId;
}

/**
 * Rebuild a store array from a replicated snapshot in one pass: each `next` row is merged with
 * the row of the same id in `current` (undefined when new); rows missing from `next` are dropped.
 */
export function mergeById<N extends { id: string }, C extends { id: string }, R>(
  next: readonly N[],
  current: readonly C[],
  merge: (replicated: N, existing: C | undefined) => R
): R[] {
  const currentById = indexById(current);
  return next.map(replicated => merge(replicated, currentById.get(replicated.id)));
}
