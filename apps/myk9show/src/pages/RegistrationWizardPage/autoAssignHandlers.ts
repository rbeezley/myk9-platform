/**
 * Pure handler auto-assignment for the registration wizard.
 *
 * No workflow has a dedicated handler step (MYK9-2020), so every entry
 * (dog + class) gets a default handler. This computes the next assignment map
 * from the current class selections, filling in only entries that don't already
 * have a handler so a user's manual override is never clobbered.
 *
 * MYK9-2695 (owner, 2026-12-02): the default is the dog's handler from its other
 * entries on this show when they name one; otherwise the dog's owner.
 *
 * INTENT: returns the SAME `prev` reference when nothing changed, so the caller's
 * `setHandlerAssignments(prev => ...)` can no-op and avoid a needless re-render.
 */

import { makeHandlerKey } from '@/types/show-registration-types';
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
  dogId?: string | undefined;
  handlerId?: string | null | undefined;
  handler?: string | null | undefined;
  entryStatus?: string | undefined;
  checkInStatus?: string | undefined;
  deletedAt?: string | null | undefined;
}

const sameName = (a: string | null | undefined, b: string | null | undefined): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * MYK9-2695: each dog's handler from its live entries on this show. Soft-deleted rows (a reversed
 * move-up keeps its entry status) and withdrawn, scratched and pulled entries do not count. The
 * displayed name decides the handler and the person link travels with it, so two names sharing
 * one retained link disagree, and a typed name with no link is kept without inferring a person.
 * A dog is listed only when every live entry that names a handler names the same one: entries
 * that disagree leave the choice to the owner default rather than guess between them.
 */
export function handlersFromShowEntries(
  entries: readonly ShowEntryHandlerRow[]
): ShowHandlersByDog {
  const found = new Map<string, { handlerId: string; handlerName: string } | null>();
  for (const entry of entries) {
    const handlerName = entry.handler?.trim();
    const handlerId = entry.handlerId?.trim() ?? '';
    if (!entry.dogId || !handlerName || entry.deletedAt) continue;
    if (getClassReEntryBlock(entry.entryStatus, entry.checkInStatus) !== 'entered') continue;
    const current = found.get(entry.dogId);
    if (current === undefined) {
      found.set(entry.dogId, { handlerId, handlerName });
    } else if (
      current !== null &&
      (current.handlerId !== handlerId || !sameName(current.handlerName, handlerName))
    ) {
      found.set(entry.dogId, null);
    }
  }
  const handlers = new Map<string, { handlerId: string; handlerName: string }>();
  for (const [dogId, handler] of found) {
    if (handler) handlers.set(dogId, handler);
  }
  return handlers;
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
      : { handlerId: dog!.ownerId!, handlerName: dog!.ownerName || 'Owner', isOwner: true };

    selection.selectedClasses.forEach(cls => {
      const key = makeHandlerKey(selection.dogId, cls.classId);
      const current = newAssignments[key];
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
