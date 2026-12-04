/**
 * MYK9-2704: what the Finish list's handler line lands on. The link names the dogs it counted
 * (`dogs=`); this lists exactly those entries, by class and then handler, and says which of them
 * STILL share a handler. "Still" matters: the mark is recomputed from the entries as they are now
 * with the Finish line's own rule (`readHandlerClashes`), so a successful Change handler clears
 * both dogs of that pair and leaves any other pair marked.
 */
import { handlerClashHref } from '@/features/show-closeout/finishList';
import {
  handlerClashKey,
  type HandlerClashGroup,
  readHandlerClashGroups,
  readHandlerClashes,
  type HandlerClashEntry,
} from '@/features/show-closeout/handlerClash';
import type { EntryManagementEntry } from '@/types/entry-management-types';

export interface HandlerClashLandingEntry {
  entry: EntryManagementEntry;
  /** True while another named dog in the same class still has this dog's handler. */
  sharesHandler: boolean;
}

export interface HandlerClashLandingHandler {
  /** The clash rule's own identity for this handler in this class; use it as the React key. */
  handlerKey: string;
  /** What the desk shows; never used to group. */
  handlerName: string;
  entries: HandlerClashLandingEntry[];
  /**
   * Names the dogs that share this handler now, offered for confirmation only when the dogs shown
   * are exactly that group; null when fewer than two share it, or when the group holds dogs this
   * list does not show (MYK9-2704).
   */
  signature: string | null;
  /** Where the live group is, when it holds dogs this list does not show; else null. */
  updatedGroupHref: string | null;
  /** True once the secretary confirmed this exact group shares a handler on purpose. */
  confirmed: boolean;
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

/**
 * The named entries the Finish line still counts. The rule runs over EVERY entry, then keeps the
 * named ones: a dog whose new handler clashes with a dog the link did not name is still counted.
 */
export function currentHandlerClashEntryIds(
  entries: readonly EntryManagementEntry[],
  namedIds: ReadonlySet<string>,
  confirmed?: ReadonlySet<string>
): Set<string> {
  const counted = readHandlerClashes(entries.map(toClashEntry), confirmed)?.entryIds ?? [];
  return new Set(counted.filter(id => namedIds.has(id)));
}

interface ClassBucket {
  label: string;
  order: string;
  handlers: Map<string, HandlerClashLandingHandler>;
}

export function buildHandlerClashLanding(
  entries: readonly EntryManagementEntry[],
  namedIds: ReadonlySet<string>,
  confirmed: ReadonlySet<string> = new Set()
): HandlerClashLandingClass[] {
  const named = entries.filter(entry => namedIds.has(entry.id));
  const flagged = currentHandlerClashEntryIds(entries, namedIds, confirmed);
  const groupByEntryId = new Map<string, HandlerClashGroup>();
  for (const group of readHandlerClashGroups(entries.map(toClashEntry)) ?? []) {
    for (const id of group.entryIds) groupByEntryId.set(id, group);
  }
  const shownByHandlerKey = new Map<string, Set<string>>();
  for (const entry of named) {
    const key = handlerClashKey(toClashEntry(entry));
    if (key) shownByHandlerKey.set(key, (shownByHandlerKey.get(key) ?? new Set()).add(entry.id));
  }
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
    const handlerKey = handlerClashKey(toClashEntry(entry)) ?? `alone\u0000${entry.id}`;
    const group = groupByEntryId.get(entry.id);
    const shown = shownByHandlerKey.get(handlerKey);
    // Confirm only what is on screen: a group with a dog this list does not show links instead.
    const exact =
      !!group &&
      !!shown &&
      shown.size === group.entryIds.length &&
      group.entryIds.every(id => shown.has(id));
    const handler = bucket.handlers.get(handlerKey) ?? {
      handlerKey,
      handlerName: entry.handlerName,
      entries: [],
      signature: exact ? group.signature : null,
      updatedGroupHref:
        group && !exact ? handlerClashHref(entry.showId, [group.classId], group.entryIds) : null,
      confirmed: !!group && confirmed.has(group.signature),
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
