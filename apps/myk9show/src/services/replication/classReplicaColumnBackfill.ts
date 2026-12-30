/**
 * MYK9-3294: one full class sync per scope after the replica gains a column.
 *
 * Adding a nullable column to `classes` does not move any row's `updated_at`, so an incremental
 * pass never re-reads the classes a device already holds, and they keep no value for the new
 * column (read as "not loaded", so Edit class hides the field) until the 24-hour full sync. Each
 * scope ('' = the unscoped pass, or a trial id) runs one forced full sync after the version
 * changes and is marked done only when that sync succeeds. Offline, the sync fails and the cached
 * rows stay as they are; the next pass tries again.
 *
 * Kept in localStorage. A lost marker only costs one extra full sync.
 */
const STORAGE_KEY = 'myk9:classReplicaColumns';

/** Bump when a new class column must reach rows cached before it existed. */
export const CLASS_REPLICA_COLUMNS_VERSION = '20261230034500-judging-time';

interface Marker {
  version: string;
  scopes: string[];
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

function read(): Marker {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Marker>) : undefined;
    if (parsed?.version === CLASS_REPLICA_COLUMNS_VERSION && Array.isArray(parsed.scopes)) {
      return { version: parsed.version, scopes: parsed.scopes.filter(s => typeof s === 'string') };
    }
  } catch {
    // Unreadable marker: treat as not done.
  }
  return { version: CLASS_REPLICA_COLUMNS_VERSION, scopes: [] };
}

/** Whether this scope still owes its one full sync for the current class columns. */
function owed(scopeId: string): boolean {
  return !read().scopes.includes(scopeId);
}

/** Record that a successful pass of this scope read the current class columns (idempotent). */
function settle(scopeId: string): void {
  const marker = read();
  if (marker.scopes.includes(scopeId)) return;
  try {
    storage()?.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: marker.version, scopes: [...marker.scopes, scopeId] })
    );
  } catch {
    // Storage full or blocked: the scope repeats its full sync next time.
  }
}

export const classColumnsBackfill = { owed, settle };
