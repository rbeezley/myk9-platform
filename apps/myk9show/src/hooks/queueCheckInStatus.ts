import {
  EXCLUDED_ENTRY_STATUSES,
  NOT_ACCEPTED_ENTRY_STATUSES,
  notRunningStateOf,
  toRunOrderRow,
} from '../../../../supabase/functions/_shared/runOrder';
import type { ShowEntry } from '@/store/entry-store-types';

/** One row of the notification snapshot's entry read. */
export interface NotificationEntryRow {
  id: string;
  dog_id: string;
  class_id: string;
  show_id: string;
  check_in_status: string | null;
  armband: string | null;
  is_scored: boolean | null;
  result_status: string | null;
  dog_call_name: string | null;
  run_order?: number | null;
  entry_status?: string | null;
  is_in_ring?: boolean | null;
  deleted_at?: string | null;
  /** The server's held verdict (MYK9-1162): waiting for a registration number, no place in line. */
  awaiting_registration_number?: boolean | null;
  /** The server's finished verdict (MYK9-2786): done, with the result possibly withheld. */
  is_finished?: boolean | null;
}

/**
 * The check-in status the shared run queue reads (MYK9-1941), from the shared run-order row
 * (`toRunOrderRow`, MYK9-2630): a row out of line (withdrawn, moved, pulled, scored, held, deleted
 * or Pending, MYK9-2412) is `pulled` here and never counted ahead. Only a row in line can be in the
 * ring.
 */
export function queueCheckInStatus(
  row: NotificationEntryRow
): ShowEntry['checkInStatus'] | undefined {
  const queue = toRunOrderRow({
    id: row.id,
    entryStatus: row.entry_status,
    // NULL is the column default, as the replicated mapper and the server read it (MYK9-995).
    checkInStatus: row.check_in_status ?? 'no-status',
    resultStatus: row.result_status,
    isScored: row.is_scored,
    isInRing: row.is_in_ring,
    deleted: row.deleted_at != null,
    held: row.awaiting_registration_number,
    finished: row.is_finished,
  });
  if (!queue.inLine) return 'pulled';
  if (queue.inRing) return 'in-ring';
  return (row.check_in_status as ShowEntry['checkInStatus']) ?? undefined;
}

/**
 * Is this dog still entered in this class (MYK9-3508)? Who hears that it is starting, as
 * push-trigger-class-status decides it: not withdrawn, moved, declined, pulled or deleted. A
 * scored dog counts, because the first score is what turns the class `in_progress`.
 */
export function isStillInClass(row: NotificationEntryRow): boolean {
  const lifecycle = row.entry_status?.trim().toLowerCase() ?? '';
  if (row.deleted_at != null) return false;
  if (EXCLUDED_ENTRY_STATUSES.has(lifecycle) || NOT_ACCEPTED_ENTRY_STATUSES.has(lifecycle)) {
    return false;
  }
  const notRunning = notRunningStateOf({
    entryStatus: lifecycle,
    checkInStatus: row.check_in_status,
    resultStatus: row.result_status,
  });
  return notRunning === null || notRunning === 'pending';
}
