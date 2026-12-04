/**
 * MYK9-2031: dogs that share one handler in the same class, derived from the entries the Results
 * tab already reads. Nothing is stored: the wizard's "Decide at the show" saves the owner as
 * every dog's handler, so one person handling two dogs in a class is the trace it leaves. The
 * marked catalog names the handler when it differs from the owner (AKC Scent Work Regulations
 * ch. 3 sec. 36), so the secretary settles these first with Change handler on the entry. The
 * clash clears itself once one of the dogs names someone else. MYK9-2704: "the same handler" is
 * the handler the desk shows (`handler_identity`), not the person id, and the result also lists
 * the entries it counted so the link can land on exactly those dogs.
 *
 * "Live" is the Results rows' rule: `isExpectedEntry` (not withdrawn, pulled, moved or deleted)
 * and not still pending acceptance. An entry with no class,
 * or with no handler person on the row, cannot clash and is skipped. `undefined` is "unknown",
 * never 0: a live entry whose row does not carry `handler_id` at all means the read cannot say.
 */
import { isExpectedEntry } from '@/features/_shared/entryAccounting';
import { isPendingEntryStatus } from '@/features/entry-operations/classEntryBreakdown';
import type { WhatIsLeftInput } from './whatIsLeft';

export interface HandlerClashEntry {
  id?: string | undefined;
  class_id?: string | null | undefined;
  /** `undefined` = this read does not carry the column; `null` = no handler person on the row. */
  handler_id?: string | null | undefined;
  /**
   * The handler the desk, catalog and XML show (MYK9-2704): entered text, else the assigned
   * person, else the owner. `undefined` = this read does not carry it.
   */
  handler_identity?: { name?: string | null | undefined; source?: string | undefined } | undefined;
  entry_status?: string | null | undefined;
  check_in_status?: string | null | undefined;
  deleted_at?: string | null | undefined;
}

/**
 * Who handles the dog, as the desk shows it (MYK9-2704): two dogs carrying one person id but
 * naming two handlers are two handlers. Falls back to the person id when no name is shown, and
 * `null` when the row names nobody.
 */
function handlerKey(entry: HandlerClashEntry): string | null {
  const identity = entry.handler_identity;
  const name = identity && identity.source !== 'unknown' ? identity.name?.trim() : '';
  if (name) return `name:${name.toLocaleLowerCase().split(/\s+/).join(' ')}`;
  return entry.handler_id ? `id:${entry.handler_id}` : null;
}

/**
 * The one identity the clash rule groups by: the class plus who handles the dog. Two live dogs
 * with the same key clash. `null` when the row has no class or names nobody. The landing the
 * Finish line links to groups by this too, so the two can never disagree (MYK9-2704).
 */
export function handlerClashKey(entry: HandlerClashEntry): string | null {
  const who = handlerKey(entry);
  if (!entry.class_id || !who) return null;
  return `${entry.class_id}\u0000${who}`;
}

/** One group of live dogs that share a handler in a class. */
export interface HandlerClashGroup {
  classId: string;
  entryIds: string[];
  /** Names this exact set of dogs: a confirmation holds only while the group is unchanged. */
  signature: string;
}

/**
 * The signature a confirmation is stored under (MYK9-2704): the class and handler the rule groups
 * by (`handlerClashKey`) plus the sorted entry ids. Giving the same dogs a different handler, or
 * a different class, is a new group that nobody confirmed. The key's NUL separator becomes a pipe
 * because Postgres text and jsonb cannot hold NUL.
 */
export function handlerClashSignature(groupKey: string, entryIds: readonly string[]): string {
  return `${groupKey.split('\u0000').join('|')}|${[...entryIds].sort().join(',')}`;
}

/**
 * Every group of two or more live dogs sharing a handler in a class, confirmed or not.
 * `undefined` when the read cannot say (a live row carries neither handler column).
 */
export function readHandlerClashGroups(
  entries: readonly HandlerClashEntry[]
): HandlerClashGroup[] | undefined {
  const live = entries.filter(
    entry =>
      !!entry.class_id &&
      isExpectedEntry({
        entry_status: entry.entry_status ?? undefined,
        check_in_status: entry.check_in_status ?? undefined,
        deleted_at: entry.deleted_at ?? undefined,
      }) &&
      // Still waiting on an accept decision: the Results rows do not list it yet either.
      !isPendingEntryStatus(entry.entry_status)
  );
  if (live.some(entry => entry.handler_id === undefined && entry.handler_identity === undefined))
    return undefined;
  const groups = new Map<string, HandlerClashEntry[]>();
  for (const entry of live) {
    const key = handlerClashKey(entry);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const result: HandlerClashGroup[] = [];
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const entryIds = group.flatMap(entry => (entry.id ? [entry.id] : []));
    result.push({
      classId: key.split('\u0000')[0] as string,
      entryIds,
      signature: handlerClashSignature(key, entryIds),
    });
  }
  return result;
}

/**
 * The line's count. `confirmed` holds the signatures of groups the secretary said share a
 * handler on purpose (MYK9-2704): those dogs are not counted.
 */
export function readHandlerClashes(
  entries: readonly HandlerClashEntry[],
  confirmed: ReadonlySet<string> = new Set()
): WhatIsLeftInput['handlerClashes'] {
  const groups = readHandlerClashGroups(entries);
  if (!groups) return undefined;
  const open = groups.filter(group => !confirmed.has(group.signature));
  return {
    count: open.reduce((sum, group) => sum + group.entryIds.length, 0),
    classIds: [...new Set(open.map(group => group.classId))],
    entryIds: open.flatMap(group => group.entryIds),
  };
}
