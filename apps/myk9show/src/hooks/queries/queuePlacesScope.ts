/**
 * MYK9-3265: which replica changes can move an exhibitor's place in line.
 *
 * A place is counted inside a class, so only a change to a row in one of the classes the
 * phone is waiting in can move it. The scope of a change is read from the replica's own rows:
 * a signature over every row in the watched classes. Anything this cannot decide (no rows
 * handed over, an own entry missing from the replica, a row with no class) returns `null`,
 * and the caller refreshes exactly as it did before this file existed.
 */

interface ScopeRow {
  id?: unknown;
  classId?: unknown;
  class_id?: unknown;
}

function rowClassId(row: ScopeRow): string | undefined {
  const value = row.classId ?? row.class_id;
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * The signature of the watched classes in `rows`, or `null` when the scope is uncertain.
 * Two signatures are equal only when the same classes hold the same rows with the same
 * contents, so a class move, an added or removed row and any field change all differ.
 */
export function queuePlacesScopeSignature(
  rows: unknown,
  entryIds: readonly string[]
): string | null {
  if (!Array.isArray(rows) || entryIds.length === 0) return null;
  const byId = new Map<string, ScopeRow>();
  for (const row of rows as ScopeRow[]) {
    if (row && typeof row.id === 'string') byId.set(row.id, row);
  }
  const watched = new Set<string>();
  for (const entryId of entryIds) {
    const own = byId.get(entryId);
    const classId = own ? rowClassId(own) : undefined;
    if (!classId) return null;
    watched.add(classId);
  }
  const inScope: string[] = [];
  for (const row of rows as ScopeRow[]) {
    const classId = row ? rowClassId(row) : undefined;
    if (!classId) {
      // A row with no class could be in any class: the scope is not decidable.
      return null;
    }
    if (watched.has(classId)) inScope.push(JSON.stringify(row));
  }
  inScope.sort();
  return `${[...watched].sort().join(',')}|${inScope.join('\n')}`;
}
