/**
 * MYK9-2704: what the Finish list's handler line lands on. The link names the dogs it counted
 * (`dogs=`); this lists exactly those entries, by class and then handler, and says which of them
 * STILL share a handler. "Still" matters: the mark is recomputed from the entries as they are now
 * with the Finish line's own rule (`readHandlerClashes`), so a successful Change handler clears
 * both dogs of that pair and leaves any other pair marked.
 */
import { readHandlerClashes, type HandlerClashEntry } from '@/features/show-closeout/handlerClash';
import type { EntryManagementEntry } from '@/types/entry-management-types';

export interface HandlerClashLandingEntry {
  entry: EntryManagementEntry;
  /** True while another named dog in the same class still has this dog's handler. */
  sharesHandler: boolean;
}

export interface HandlerClashLandingHandler {
  handlerName: string;
  entries: HandlerClashLandingEntry[];
}

export interface HandlerClashLandingClass {
  classKey: string;
  classLabel: string;
  handlers: HandlerClashLandingHandler[];
}

function toClashEntry(entry: EntryManagementEntry): HandlerClashEntry {
  const cls = entry.classes[0];
  const named = !!entry.handlerName && entry.handlerName !== 'Not specified';
  return {
    id: entry.id,
    class_id: cls?.classId ?? null,
    handler_id: entry.handlerId,
    handler_identity: {
      name: named ? entry.handlerName : null,
      source: named ? 'entered' : 'unknown',
    },
    entry_status: entry.rawEntryStatus ?? entry.entryStatus,
    check_in_status: cls?.checkInStatus,
  };
}

/** The named entries that still share a handler in their class, by the Finish line's rule. */
export function currentHandlerClashEntryIds(
  entries: readonly EntryManagementEntry[],
  namedIds: ReadonlySet<string>
): Set<string> {
  const named = entries.filter(entry => namedIds.has(entry.id));
  return new Set(readHandlerClashes(named.map(toClashEntry))?.entryIds ?? []);
}

interface ClassBucket {
  label: string;
  order: string;
  handlers: Map<string, HandlerClashLandingHandler>;
}

export function buildHandlerClashLanding(
  entries: readonly EntryManagementEntry[],
  namedIds: ReadonlySet<string>
): HandlerClashLandingClass[] {
  const named = entries.filter(entry => namedIds.has(entry.id));
  const flagged = currentHandlerClashEntryIds(named, namedIds);
  const classes = new Map<string, ClassBucket>();
  for (const entry of named) {
    const cls = entry.classes[0];
    const classKey = cls?.classId ?? 'no-class';
    const label = cls ? [cls.number, cls.name].filter(Boolean).join(' ') : 'No class';
    const bucket: ClassBucket = classes.get(classKey) ?? {
      label,
      order: `${cls?.trialDate ?? ''}|${cls?.number ?? ''}|${label}`,
      handlers: new Map(),
    };
    const handlerKey = entry.handlerName.trim().toLocaleLowerCase();
    const handler = bucket.handlers.get(handlerKey) ?? {
      handlerName: entry.handlerName,
      entries: [],
    };
    handler.entries.push({ entry, sharesHandler: flagged.has(entry.id) });
    bucket.handlers.set(handlerKey, handler);
    classes.set(classKey, bucket);
  }
  const stillShared = (handler: HandlerClashLandingHandler) =>
    handler.entries.some(item => item.sharesHandler);
  return [...classes.entries()]
    .sort(([, a], [, b]) => a.order.localeCompare(b.order, undefined, { numeric: true }))
    .map(([classKey, bucket]) => ({
      classKey,
      classLabel: bucket.label,
      // A handler still shared comes first: that is the work left.
      handlers: [...bucket.handlers.values()]
        .map(handler => ({
          ...handler,
          entries: [...handler.entries].sort((a, b) =>
            a.entry.dogName.localeCompare(b.entry.dogName)
          ),
        }))
        .sort(
          (a, b) =>
            Number(stillShared(b)) - Number(stillShared(a)) ||
            a.handlerName.localeCompare(b.handlerName)
        ),
    }));
}
