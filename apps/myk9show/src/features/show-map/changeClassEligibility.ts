import { isOnClassRunList } from '@/features/_shared/entryAccounting';
import { isPendingEntryStatus } from '@/features/entry-operations/classEntryBreakdown';
import { getTrialRegistry } from '@/features/registries';
import type { ShowMapStatusKind } from './showMapTypes';

/**
 * The ONE eligibility rule for "Change class", as pure facts. The Show Map tree
 * (`canMoveUpEntry`, the Overview door) and the entry form's row menu both read
 * it, so the two doors cannot disagree about who may be moved.
 *
 * A change is offered while the DOG has not run (owner, 2026-11-26, MYK9-2476, replacing the
 * 2026-10-03 "class has not started" half of the MYK9-976 rule): an accepted entry that has not
 * run, is not in the ring and was not moved, pulled or scratched, even when its class has
 * started, so a wrong class found at the ring is fixed in place. A finished or cancelled class
 * still blocks. The rulebooks' class change deadlines (AKC Scent Work Ch. 3 s21 and UKC Nosework:
 * 30 minutes before judging starts; ASCA 1.5.15: silent on timing) are deliberately not enforced,
 * the same way the 30-minute deadline never was (owner, 2026-11-27: all registries); AKC and UKC
 * get a one-line note instead (`getChangeClassNote`).
 *
 * On a CLOSED show, class change goes through Reopen show (owner, 2026-11-29, MYK9-2606): close
 * finishes every class and the server moves an entry only into an open class, so the finished-class
 * reason gives way to `CHANGE_CLASS_REOPEN_REASON`. A cancelled class keeps its own reason, because
 * Reopen show restores it as cancelled. The entry-level reasons still come first, because
 * reopening cures none of them.
 */
export interface ChangeClassFacts {
  /** Raw `entries.entry_status`. */
  entryStatus?: string | null | undefined;
  /** `classifyEntryRunStatus(entry)?.kind`: muted retired, complete scored, active in the ring. */
  runStatusKind?: ShowMapStatusKind | undefined;
  /** `classifyClassStatus(class.status)?.kind`; absent reads as not started. Only complete and muted block. */
  classStatusKind?: ShowMapStatusKind | undefined;
  /** The show is closed (`isShowClosedOut(show.status)`); absent reads as not closed. */
  isShowClosed?: boolean | undefined;
}

const NOT_RUN_OR_ATTENTION: ReadonlySet<ShowMapStatusKind | undefined> = new Set([
  undefined,
  'neutral',
  'attention',
]);

/** Shown beside Change class when there is no connection; both desks say it in these words. */
export const CHANGE_CLASS_OFFLINE_REASON = 'Changing a class needs a connection.';
/** Shown beside Change class on a closed show, where the class is finished (a cancelled class keeps its own reason). */
export const CHANGE_CLASS_REOPEN_REASON = 'Reopen the show to change a class.';
/** Shown beside Change handler when there is no connection (the handler save is online-only). */
export const CHANGE_HANDLER_OFFLINE_REASON = 'Changing a handler needs a connection.';

/** Why this entry cannot change class, in words for the secretary; null when it can. */
export function getChangeClassBlock(facts: ChangeClassFacts): string | null {
  const { entryStatus, runStatusKind, classStatusKind, isShowClosed } = facts;
  if (!NOT_RUN_OR_ATTENTION.has(runStatusKind)) {
    if (runStatusKind === 'complete') return 'This entry has already run.';
    if (runStatusKind === 'active') return 'This entry is in the ring.';
    // muted: moved, pulled or scratched (MYK9-825).
    return 'This entry was already moved or removed.';
  }
  // Owner decision 2026-10-03 (MYK9-976): hidden until accepted, never on a withdrawn,
  // scratched or not-accepted entry.
  if (isPendingEntryStatus(entryStatus)) return 'Accept this entry first.';
  if (!isOnClassRunList({ entryStatus: entryStatus ?? undefined }))
    return 'This entry is withdrawn or scratched.';
  // A closed show says so whatever its class reads: an Accept that slipped in under the close
  // re-derives the class to `upcoming` (MYK9-2622), so the show, not the class, is the reason.
  if (isShowClosed && classStatusKind !== 'muted') return CHANGE_CLASS_REOPEN_REASON;
  // A started class (active) still takes the change; only a finished or cancelled one cannot.
  if (classStatusKind === 'complete') return 'Its class is finished.';
  if (classStatusKind === 'muted') return 'Its class was cancelled.';
  return null;
}

export function canChangeClass(facts: ChangeClassFacts): boolean {
  return getChangeClassBlock(facts) === null;
}

/**
 * One plain line shown beside an offered Change class on a class whose stored status says it
 * has started, for the registries whose rulebook sets a class change deadline (AKC, UKC); `null`
 * for ASCA, whose rules are silent on timing, and for a class that has not started.
 * Informational only. The stored status can lag the ring by one dog (it flips once a dog is
 * accounted for); for a line that enforces nothing that is accepted (MYK9-2476, convergence stop
 * on PR #4510: inferring "judging has begun" from per-dog evidence drew review findings each round).
 */
export function getChangeClassNote(input: {
  registryId?: string | null | undefined;
  classStatusKind?: ShowMapStatusKind | undefined;
}): string | null {
  if (input.classStatusKind !== 'active') return null;
  const registryId = getTrialRegistry({ registryId: input.registryId }).id;
  if (registryId !== 'AKC' && registryId !== 'UKC') return null;
  return "The rulebook's class change deadline has passed. This change is your call.";
}
