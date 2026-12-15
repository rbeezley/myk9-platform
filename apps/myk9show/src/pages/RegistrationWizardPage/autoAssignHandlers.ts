/**
 * Pure handler auto-assignment for the registration wizard.
 *
 * No workflow has a dedicated handler step (MYK9-2020), so every entry
 * (dog + class) gets a default handler. This computes the next assignment map
 * from the current class selections, filling in only entries that don't already
 * have a handler so a user's manual override is never clobbered.
 *
 * MYK9-2695 (owner, 2026-12-02): the default is the handler on the dog's most recent live
 * entry on this show; otherwise the dog's owner.
 *
 * INTENT: returns the SAME `prev` reference when nothing changed, so the caller's
 * `setHandlerAssignments(prev => ...)` can no-op and avoid a needless re-render.
 */

import { makeHandlerKey, OWNER_HANDLER_FALLBACK_LABEL } from '@/types/show-registration-types';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import type { Dog } from '@/types/dog-types';
import { getClassReEntryBlock } from '@/services/entryDisplay/classReEntry';

export type HandlerCandidateDog = Pick<Dog, 'id' | 'ownerId' | 'ownerName'>;

/**
 * The handler a dog's other entries on this show name, by dog id. `handlerId` is '' for a typed
 * handler with no person link, as the wizard's own typed handler is (HandlerClashSection).
 */
export type ShowHandlersByDog = ReadonlyMap<string, { handlerId: string; handlerName: string }>;

/** The fields of an existing entry on this show that decide its dog's handler. */
export interface ShowEntryHandlerRow {
  id?: string | undefined;
  dogId?: string | undefined;
  handlerId?: string | null | undefined;
  handler?: string | null | undefined;
  entryStatus?: string | undefined;
  checkInStatus?: string | undefined;
  deletedAt?: string | null | undefined;
  submittedAt?: string | undefined;
  createdAt?: string | undefined;
}

const sameName = (a: string | null | undefined, b: string | null | undefined): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

const enteredAt = (entry: ShowEntryHandlerRow): number => {
  const time = Date.parse(entry.submittedAt ?? entry.createdAt ?? '');
  return Number.isNaN(time) ? 0 : time;
};

/** Newer first; a tie goes to the greater id so the answer never depends on row order. */
const isNewer = (a: ShowEntryHandlerRow, b: ShowEntryHandlerRow): boolean =>
  enteredAt(a) !== enteredAt(b) ? enteredAt(a) > enteredAt(b) : (a.id ?? '') > (b.id ?? '');

/**
 * MYK9-2695 (owner, 2026-12-02): each dog's handler is copied exactly as stored, name and person
 * link together, from its most recent live entry on this show that names a handler. Soft-deleted
 * rows (a reversed move-up keeps its entry status) and withdrawn, scratched and pulled entries do
 * not count. A typed name with no link keeps an empty link; no person is inferred.
 */
export function handlersFromShowEntries(
  entries: readonly ShowEntryHandlerRow[]
): ShowHandlersByDog {
  const newest = new Map<string, ShowEntryHandlerRow>();
  for (const entry of entries) {
    if (!entry.dogId || entry.deletedAt) continue;
    if (getClassReEntryBlock(entry.entryStatus, entry.checkInStatus) !== 'entered') continue;
    const current = newest.get(entry.dogId);
    if (!current || isNewer(entry, current)) newest.set(entry.dogId, entry);
  }
  const handlers = new Map<string, { handlerId: string; handlerName: string }>();
  for (const [dogId, entry] of newest) {
    // The newest live entry decides, as stored: one with no handler named leaves the owner default,
    // never an older entry's handler.
    if (!entry.handler?.trim()) continue;
    handlers.set(dogId, {
      handlerId: entry.handlerId?.trim() ?? '',
      handlerName: entry.handler!.trim(),
    });
  }
  return handlers;
}

/**
 * MYK9-3094: the one typed handler every entry of this dog already in the cart shares, with its
 * person link intact. A class added later takes it instead of the show or owner default, so a
 * handler entered once keeps applying. Entries that differ, or the owner, give nothing to copy.
 */
function sharedCartHandler(
  assignments: Readonly<Record<string, HandlerInfo>>,
  dogId: string,
  classIds: readonly string[]
): HandlerInfo | undefined {
  let shared: HandlerInfo | undefined;
  for (const classId of classIds) {
    const existing = assignments[makeHandlerKey(dogId, classId)];
    if (!existing) continue;
    if (existing.isOwner || !existing.handlerName.trim()) return undefined;
    if (!shared) shared = existing;
    else if (!sameName(shared.handlerName, existing.handlerName)) return undefined;
  }
  return shared;
}

const sameHandler = (a: HandlerInfo, b: HandlerInfo): boolean =>
  a.handlerId === b.handlerId && a.handlerName === b.handlerName && a.isOwner === b.isOwner;

/**
 * `autoDefaults` (optional) holds the assignment objects this function wrote. One still in place,
 * by identity, was never edited (an edit writes a new object), so a later call may replace it
 * when the show's handlers name someone else. Anything else already assigned is never replaced.
 */
export function autoAssignHandlers(
  prev: Record<string, HandlerInfo>,
  classSelections: ClassSelectionData[],
  dogs: HandlerCandidateDog[],
  showHandlers: ShowHandlersByDog = new Map(),
  autoDefaults?: WeakSet<HandlerInfo>
): Record<string, HandlerInfo> {
  const newAssignments = { ...prev };
  let hasNewAssignments = false;

  classSelections.forEach(selection => {
    const dog = dogs.find(d => d.id === selection.dogId);
    const showHandler = showHandlers.get(selection.dogId);
    if (!showHandler && (!dog || !dog.ownerId)) return;

    const handler: HandlerInfo = showHandler
      ? {
          handlerId: showHandler.handlerId,
          handlerName: showHandler.handlerName,
          // The owner only when it is the owner's own link AND name, never a typed alternate
          // stored beside a retained owner link.
          isOwner:
            !!dog?.ownerId &&
            showHandler.handlerId === dog.ownerId &&
            sameName(showHandler.handlerName, dog.ownerName),
        }
      : {
          handlerId: dog!.ownerId!,
          handlerName: dog!.ownerName || OWNER_HANDLER_FALLBACK_LABEL,
          isOwner: true,
        };

    const classIds = selection.selectedClasses.map(cls => cls.classId);
    const carried = sharedCartHandler(prev, selection.dogId, classIds);

    selection.selectedClasses.forEach(cls => {
      const key = makeHandlerKey(selection.dogId, cls.classId);
      const current = newAssignments[key];
      if (!current && carried) {
        newAssignments[key] = { ...carried };
        hasNewAssignments = true;
        return;
      }
      // A default this function wrote earlier, still unedited, may be upgraded (MYK9-2695: the
      // owner written while the role was resolving, before the show's handler was known).
      const replaceable =
        !!current && !!autoDefaults?.has(current) && !sameHandler(current, handler);
      if (!current || replaceable) {
        const written = { ...handler };
        autoDefaults?.add(written);
        newAssignments[key] = written;
        hasNewAssignments = true;
      }
    });
  });

  return hasNewAssignments ? newAssignments : prev;
}
