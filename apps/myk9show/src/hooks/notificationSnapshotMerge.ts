// MYK9-3205: fold a narrow read into the last full notification snapshot, so one changed
// class does not re-read every class of every monitored show. Completeness is never inferred
// from a partial read: any doubt returns null and the caller reads the whole show again.

import type { ReadMarks } from '@/hooks/notificationChangesRead';

export interface SnapshotParts {
  entries: unknown[];
  classes: unknown[];
}

interface ClassLike {
  id: string;
  trial?: { show_id?: string | null } | null;
}
interface EntryLike {
  class_id: string;
}

const classOf = (row: unknown) => row as ClassLike;
const entryOf = (row: unknown) => row as EntryLike;

/**
 * Replace the named classes (rows and entries) with a fresh read of them. Null when the read is
 * not trustworthy: a requested class came back missing (deleted or moved, so its show needs a
 * full read), belongs to another show, or is not in the base (a class the monitor never saw).
 */
export function mergeClassSnapshot<T extends SnapshotParts & ReadMarks>(
  base: T,
  fresh: SnapshotParts & ReadMarks,
  requestedClassIds: ReadonlySet<string>,
  showId: string
): T | null {
  const baseIds = new Set(base.classes.map(row => classOf(row).id));
  const freshIds = new Set(fresh.classes.map(row => classOf(row).id));
  for (const id of requestedClassIds) {
    if (!freshIds.has(id) || !baseIds.has(id)) return null;
  }
  for (const row of fresh.classes) {
    if (!requestedClassIds.has(classOf(row).id)) return null;
    if (classOf(row).trial?.show_id !== showId) return null;
  }
  for (const row of fresh.entries) {
    if (!requestedClassIds.has(entryOf(row).class_id)) return null;
  }
  return {
    ...base,
    classes: [
      ...base.classes.filter(row => !requestedClassIds.has(classOf(row).id)),
      ...fresh.classes,
    ],
    entries: [
      ...base.entries.filter(row => !requestedClassIds.has(entryOf(row).class_id)),
      ...fresh.entries,
    ],
    readAt: { ...base.readAt, ...fresh.readAt },
  };
}

/**
 * Replace the named classes' own rows, keeping their entries (MYK9-3862: the entries come from a
 * changes read). Null on the same doubts as `mergeClassSnapshot`.
 */
export function mergeClassRows<T extends SnapshotParts>(
  base: T,
  classes: unknown[],
  requestedClassIds: ReadonlySet<string>,
  showId: string
): T | null {
  const entries = base.entries.filter(row => requestedClassIds.has(entryOf(row).class_id));
  return mergeClassSnapshot(base, { classes, entries }, requestedClassIds, showId);
}

/** Replace everything the base holds for one show with a fresh read of that show. */
export function mergeShowSnapshot<T extends SnapshotParts & ReadMarks>(
  base: T,
  fresh: SnapshotParts & ReadMarks,
  showId: string
): T {
  // A class that moved in from another monitored show is dropped there too, never held twice.
  const dropped = new Set([
    ...base.classes
      .filter(row => classOf(row).trial?.show_id === showId)
      .map(row => classOf(row).id),
    ...fresh.classes.map(row => classOf(row).id),
  ]);
  return {
    ...base,
    classes: [...base.classes.filter(row => !dropped.has(classOf(row).id)), ...fresh.classes],
    entries: [...base.entries.filter(row => !dropped.has(entryOf(row).class_id)), ...fresh.entries],
    // A show read without a server mark loses its old one, so it is read whole until it has one.
    since: {
      ...Object.fromEntries(Object.entries(base.since ?? {}).filter(([id]) => id !== showId)),
      ...fresh.since,
    },
    readAt: { ...base.readAt, ...fresh.readAt },
  };
}
