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

/** The handler a dog's other entries on this show name, by dog id. */
export type ShowHandlersByDog = ReadonlyMap<string, { handlerId: string; handlerName: string }>;

/** The fields of an existing entry on this show that decide its dog's handler. */
export interface ShowEntryHandlerRow {
  dogId?: string | undefined;
  handlerId?: string | undefined;
  handler?: string | undefined;
  entryStatus?: string | undefined;
  checkInStatus?: string | undefined;
}

/**
 * MYK9-2695: each dog's handler from its live entries on this show (withdrawn, scratched and
 * pulled entries do not count). A dog is listed only when every live entry that names a handler
 * names the SAME person: entries that disagree leave the choice to the owner default rather than
 * guess between them.
 */
export function handlersFromShowEntries(
  entries: readonly ShowEntryHandlerRow[]
): ShowHandlersByDog {
  const found = new Map<string, { handlerId: string; handlerName: string } | null>();
  for (const entry of entries) {
    const handlerId = entry.handlerId?.trim();
    const handlerName = entry.handler?.trim();
    if (!entry.dogId || !handlerId || !handlerName) continue;
    if (getClassReEntryBlock(entry.entryStatus, entry.checkInStatus) !== 'entered') continue;
    const current = found.get(entry.dogId);
    if (current === undefined) {
      found.set(entry.dogId, { handlerId, handlerName });
    } else if (current !== null && current.handlerId !== handlerId) {
      found.set(entry.dogId, null);
    }
  }
  const handlers = new Map<string, { handlerId: string; handlerName: string }>();
  for (const [dogId, handler] of found) {
    if (handler) handlers.set(dogId, handler);
  }
  return handlers;
}

export function autoAssignHandlers(
  prev: Record<string, HandlerInfo>,
  classSelections: ClassSelectionData[],
  dogs: HandlerCandidateDog[],
  showHandlers: ShowHandlersByDog = new Map()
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
          isOwner: showHandler.handlerId === dog?.ownerId,
        }
      : { handlerId: dog!.ownerId!, handlerName: dog!.ownerName || 'Owner', isOwner: true };

    selection.selectedClasses.forEach(cls => {
      const key = makeHandlerKey(selection.dogId, cls.classId);
      if (!newAssignments[key]) {
        newAssignments[key] = { ...handler };
        hasNewAssignments = true;
      }
    });
  });

  return hasNewAssignments ? newAssignments : prev;
}
