/**
 * MYK9-2636: an UPDATE sends only the columns its caller changed.
 *
 * A table's mapper projects the whole replica row, so a queued UPDATE built from
 * it writes back every column at this device's last-seen value. When another
 * device or a server trigger moved a column meanwhile, an unrelated edit puts the
 * stale value back. Deny-listing the server-owned columns one at a time left the
 * next one open, so the core narrows instead: a column is sent when the caller
 * named a key that writes it, or when its value differs from the device's copy.
 * `id` and `updated_at` always go.
 */

/** Columns every narrowed UPDATE carries regardless of what changed. */
const ALWAYS_SENT: readonly string[] = ['id', 'updated_at'];

/**
 * Probe values of different types. A mapper can coerce a key (a number through
 * Number(), a flag through !!), so one probe can serialize to the value the row
 * already holds and hide the column. A column counts when ANY probe moves it.
 */
const PROBES: readonly unknown[] = ['\u0000myk9-2636-probe\u0000', 987_654_321, null];

function stableJson(value: unknown): string {
  return JSON.stringify(value) ?? 'undefined';
}

function toSnakeCase(key: string): string {
  return key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
}

function tryToRow<T>(
  toRow: (row: T) => Record<string, unknown>,
  row: T
): Record<string, unknown> | undefined {
  try {
    return toRow(row);
  } catch {
    // A mapper may refuse a probe value (an unknown status): that probe tells us nothing.
    return undefined;
  }
}

export interface ChangedColumnsInput<T> {
  /** The device's copy of the row before this edit. */
  before: T;
  /** What the caller asked to change. Each key's columns are sent even when unchanged. */
  updates: Partial<T>;
  /** The row this edit writes locally. */
  after: T;
  /** The table's mapper from a replica row to its database columns. */
  toRow: (row: T) => Record<string, unknown>;
  /**
   * The column each key writes, for keys whose column neither its snake_case name nor a
   * probe can reveal: a mapper that folds every value it does not know into one
   * (`classStatus` -> `status`, unknown -> 'upcoming') moves nothing when probed.
   */
  keyColumns?: Readonly<Record<string, string>> | undefined;
}

/**
 * The edit's row (`toRow(after)`) narrowed to the columns it writes. The columns are
 * found through the mapper itself, so a key's column (`classStatus` -> `status`) and
 * anything derived from it are never re-declared by hand.
 */
export function changedColumnsPayload<T>({
  before,
  updates,
  after,
  toRow,
  keyColumns,
}: ChangedColumnsInput<T>): Record<string, unknown> {
  const beforeRow = toRow(before);
  const afterRow = toRow(after);
  const beforeJson = new Map(Object.entries(beforeRow).map(([c, v]) => [c, stableJson(v)]));
  const moved = (column: string, value: unknown) =>
    (beforeJson.get(column) ?? stableJson(undefined)) !== stableJson(value);
  const columns = new Set<string>(ALWAYS_SENT);

  for (const key of Object.keys(updates)) {
    // The key's own column is explicit even when no probe can move it (a mapper that
    // forces a value): the caller named it, so the write must carry it.
    for (const column of [toSnakeCase(key), keyColumns?.[key]]) {
      if (column !== undefined && column in afterRow) columns.add(column);
    }
    for (const probe of PROBES) {
      const probeRow = tryToRow(toRow, { ...before, [key]: probe } as T);
      if (!probeRow) continue;
      for (const column of Object.keys(beforeRow)) {
        if (moved(column, probeRow[column])) columns.add(column);
      }
      for (const column of Object.keys(probeRow)) {
        if (moved(column, probeRow[column])) columns.add(column);
      }
    }
  }
  for (const [column, value] of Object.entries(afterRow)) {
    if (moved(column, value)) columns.add(column);
  }
  return Object.fromEntries(Object.entries(afterRow).filter(([column]) => columns.has(column)));
}
