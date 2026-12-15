import { makeHandlerKey } from '@/types/show-registration-types';
import type { HandlerInfo } from '@/types/show-registration-types';

/**
 * MYK9-3094: enter a dog's handler once and apply it to every entry the dog has
 * in this cart, with a per-entry exception. Pure helpers over the same
 * `handlerAssignments` map the same-class question (MYK9-2021) writes, so the
 * clash check always runs on the final assignments.
 */

export interface DogHandlerView {
  /** The one typed handler when every entry carries the same non-owner name. */
  sharedName: string;
  /** Entries carry different handlers (an exception was made). */
  mixed: boolean;
}

/** The typed name exactly as entered (a trailing space must survive typing). */
export function typedHandlerName(handler: HandlerInfo | undefined): string {
  if (!handler || handler.isOwner || !handler.handlerName.trim()) return '';
  return handler.handlerName;
}

export function readDogHandler(
  assignments: Readonly<Record<string, HandlerInfo>>,
  dogId: string,
  classIds: readonly string[]
): DogHandlerView {
  const names = classIds.map(id => typedHandlerName(assignments[makeHandlerKey(dogId, id)]));
  const first = names[0] ?? '';
  const same = names.every(name => name.trim().toLowerCase() === first.trim().toLowerCase());
  return { sharedName: same ? first : '', mixed: !same };
}

/** Writes `name` to the given entries; an empty name puts the owner back. */
export function writeHandlerToClasses(
  assignments: Readonly<Record<string, HandlerInfo>>,
  dogId: string,
  classIds: readonly string[],
  name: string,
  owner: HandlerInfo
): Record<string, HandlerInfo> {
  const next = { ...assignments };
  const handler: HandlerInfo = name.trim()
    ? { handlerId: '', handlerName: name, isOwner: false }
    : owner;
  for (const classId of classIds) next[makeHandlerKey(dogId, classId)] = handler;
  return next;
}
