import type { EntryStatus } from '@myk9/core';
import type { NotRunningReason } from '@myk9/ringside/run-queue';
import { toRunOrderRow } from '../../../../../supabase/functions/_shared/runOrder';
import { isAwaitingApproval, isNonRunningEntry } from '@/features/_shared/entryAccounting';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';

/**
 * A replicated entry's ringside check-in status and in-ring flag.
 *
 * Status: a row nobody expects to run is 'pulled' even if it carries a stale 'in-ring'
 * check-in, the same ordering the run queue uses (toRunQueueEntry, MYK9-645).
 *
 * In ring: the shared rule (MYK9-1892), runnable and (is_in_ring or check-in 'in-ring'),
 * never ring_entry_time.
 */
export function ringsideEntryRingState(re: ReplicatedEntry): {
  status: EntryStatus;
  inRing: boolean;
  /** The shared row's line verdict; the queue reads it, the status word is display (MYK9-2630). */
  inLine: boolean;
  /** Out of line for a reason no check-in change can undo; see `Entry.lineClosed`. */
  lineClosed: boolean;
  /**
   * The entry lifecycle (scratched, withdrawn, absent) says the dog will not run. `status` reads
   * Pulled for it whatever the check-in column holds, so a check-in change cannot bring it back;
   * only the secretary reinstating the entry can (MYK9-1809).
   */
  notRunning: boolean;
  /** Pulled, withdrawn, absent or moved, so the row reads its own word (MYK9-1940). */
  notRunningReason: NotRunningReason | undefined;
  /** Not yet approved (Pending): the row keeps its status word but holds no place in line (MYK9-2391). */
  awaitingApproval: boolean;
} {
  const checkinStatus = re.checkInStatus ?? re.check_in_status;
  const lifecycleStatus = re.entryStatus ?? re.entry_status ?? re.status;
  const notRunning = isNonRunningEntry({ entryStatus: lifecycleStatus });
  // In ring: the shared run-order row's verdict (MYK9-2630), the one Show Desk and the queues use.
  const facts = {
    id: re.id,
    entryStatus: lifecycleStatus,
    checkInStatus: checkinStatus,
    resultStatus: re.resultStatus ?? re.result_status,
    isScored: re.isScored ?? re.is_scored,
    isInRing: re.isInRing ?? re.is_in_ring,
    deleted: (re.deletedAt ?? re.deleted_at) != null,
    held: re.awaitingRegistrationNumber ?? re.awaiting_registration_number,
    // MYK9-2786: done in this class while the result is withheld from this caller.
    finished: re.isFinished ?? re.is_finished,
  };
  const queue = toRunOrderRow(facts);
  // Out of line whatever its check-in says (held, scored, withdrawn, deleted, …): a local check-in
  // change cannot bring the dog back, so the optimistic update keeps it out (Codex round 5).
  const lineClosed = !toRunOrderRow({ ...facts, checkInStatus: 'checked-in', isInRing: false })
    .inLine;
  const inRing = queue.inRing;
  const status: EntryStatus = ringStatusWord(checkinStatus, notRunning, queue) as EntryStatus;
  const awaitingApproval = isAwaitingApproval({ entryStatus: lifecycleStatus });
  // The shared row's word, so a recorded Absent result reads Absent here as on Show Desk and paper
  // (Codex review of e564b364b); `moved` keeps its own label, as `notRunningReasonOf` orders it.
  const notRunningReason = ringsideNotRunningReason(queue.notRunning, lifecycleStatus);
  return {
    status,
    inRing,
    inLine: queue.inLine,
    lineClosed,
    notRunning,
    notRunningReason,
    awaitingApproval,
  };
}

function ringsideNotRunningReason(
  shared: string | null,
  lifecycleStatus: string | undefined
): NotRunningReason | undefined {
  if (shared === 'withdrawn' || shared === 'absent') return shared;
  if (lifecycleStatus === 'moved') return 'moved';
  return shared === 'pulled' ? 'pulled' : undefined;
}

/**
 * The status word the ringside list reads. `in-ring` only when the shared row puts the dog in the
 * ring, so the list and notifications agree (MYK9-2630); a stale `in-ring` check-in on a dog out of
 * line reads `completed` once scored, otherwise `checked-in`.
 */
function ringStatusWord(
  checkinStatus: string | undefined,
  notRunning: boolean,
  queue: { inRing: boolean; status: string | undefined }
): string {
  if (checkinStatus === 'pulled' || notRunning) return 'pulled';
  if (queue.inRing) return 'in-ring';
  if (checkinStatus === 'in-ring') return queue.status === 'completed' ? 'completed' : 'checked-in';
  return checkinStatus ?? 'no-status';
}
