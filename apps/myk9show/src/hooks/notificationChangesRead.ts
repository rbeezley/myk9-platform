// MYK9-3862: after a live signal, read only the entries that changed instead of every entry of
// each named class. The monitor's snapshot stays server-sourced: it is the last whole read plus
// what `entry_results_delta` (MYK9-3264) says moved since. Any doubt reads the whole class again.

import { features } from '@/config/features';
import { supabase } from '@/lib/supabase';
import { REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN } from '@myk9/replication';
import { readEntriesDeltaPage } from '@/services/replication/entriesDeltaRead';
import type { SnapshotParts } from '@/hooks/notificationSnapshotMerge';

/** A class is read whole again at least this often, so a removed entry cannot linger. */
export const WHOLE_CLASS_REREAD_MS = 5 * 60_000;
/** A longer answer than this is not worth applying: the named classes are read whole. */
export const CHANGES_PAGE_LIMIT = 200;

export interface ReadMarks {
  /** Per show: the server time the held entries are current from. */
  since?: Readonly<Record<string, string>>;
  /** Per class: when this device last read every entry of it (device clock, intervals only). */
  readAt?: Readonly<Record<string, number>>;
}

interface Row {
  id: string;
  class_id: string;
  updated_at?: string | null;
}

/**
 * The server's clock before a whole read of the show, the point later changes are asked from.
 * Undefined when it cannot be had: that show's classes are then always read whole.
 */
export async function fetchServerMark(showId: string): Promise<string | undefined> {
  if (!features.notificationChangesOnly) return undefined;
  try {
    const { data, error } = await supabase.rpc('entry_results_changed_since', {
      p_show_id: showId,
      p_since: new Date().toISOString(),
    });
    if (error) return undefined;
    const answer = (Array.isArray(data) ? data[0] : data) as { server_now?: string } | null;
    return answer?.server_now ?? undefined;
  } catch {
    return undefined;
  }
}

export interface EntryChanges {
  /** Changed rows of the show, any class. */
  rows: Row[];
  /** The named classes the changes are enough for. */
  classIds: Set<string>;
}

/**
 * What changed in a show since the held rows, and which of the named classes that is enough for.
 * The rest must be read whole: not read whole lately, no server mark, a failed or oversized
 * answer, or an entries signal that nothing in the answer explains (a removed entry).
 */
export async function readEntryChanges(
  base: SnapshotParts & ReadMarks,
  showId: string,
  classIds: ReadonlySet<string>,
  entrySignalled: ReadonlySet<string>,
  now = Date.now()
): Promise<EntryChanges> {
  const none: EntryChanges = { rows: [], classIds: new Set() };
  const since = base.since?.[showId];
  if (!features.notificationChangesOnly || !since) return none;
  const recent = [...classIds].filter(id => {
    const readAt = base.readAt?.[id];
    return readAt !== undefined && now - readAt < WHOLE_CLASS_REREAD_MS;
  });
  if (recent.length === 0) return none;

  let rows: Row[];
  try {
    const answer = await readEntriesDeltaPage({
      showId,
      since: Date.parse(since) - REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
      cursor: null,
      limit: CHANGES_PAGE_LIMIT,
    });
    if (answer.kind !== 'rows' || answer.rows.length >= CHANGES_PAGE_LIMIT) return none;
    rows = answer.rows as unknown as Row[];
  } catch {
    return none;
  }

  const held = new Map((base.entries as Row[]).map(row => [row.id, row]));
  // Classes with a row that is new or newer than the one held, or that such a row left.
  const explained = new Set<string>();
  for (const row of rows) {
    const before = held.get(row.id);
    if (before && before.updated_at === row.updated_at) continue;
    explained.add(row.class_id);
    if (before) explained.add(before.class_id);
  }
  return {
    rows,
    classIds: new Set(recent.filter(id => !entrySignalled.has(id) || explained.has(id))),
  };
}

/** Replace or add the changed rows of held classes, and move the show's mark forward. */
export function mergeEntryChanges<T extends SnapshotParts & ReadMarks>(
  base: T,
  rows: readonly unknown[],
  showId: string
): T {
  const heldClasses = new Set(base.classes.map(row => (row as { id: string }).id));
  const entries = new Map((base.entries as Row[]).map(row => [row.id, row]));
  let mark = base.since?.[showId];
  for (const row of rows as Row[]) {
    const before = entries.get(row.id);
    // A whole read may have landed meanwhile: never go back in time.
    if (before?.updated_at && row.updated_at) {
      if (Date.parse(row.updated_at) < Date.parse(before.updated_at)) continue;
    }
    if (heldClasses.has(row.class_id)) entries.set(row.id, row);
    else entries.delete(row.id);
    if (row.updated_at && (!mark || Date.parse(row.updated_at) > Date.parse(mark))) {
      mark = row.updated_at;
    }
  }
  return {
    ...base,
    entries: [...entries.values()],
    ...(mark ? { since: { ...base.since, [showId]: mark } } : {}),
  };
}
