/**
 * Comparing a saved column value with what an entry row holds (MYK9-3169).
 *
 * A missing column, null and "" are one value: the row mapper turns a server null into a
 * missing key for the score-detail columns, while the screens that write them store null.
 * Timestamps compare as instants, because the server returns "+00:00" where the app writes "Z".
 */
export function normaliseColumnValue(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const time = Date.parse(value);
    return Number.isNaN(time) ? value : time;
  }
  return value;
}

export function sameColumnValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(normaliseColumnValue(a)) === JSON.stringify(normaliseColumnValue(b));
}
