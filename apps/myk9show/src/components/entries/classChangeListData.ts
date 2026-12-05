/**
 * What one load of the Class changes list reads (MYK9-1978), and the words for
 * the fee difference each request line shows (MYK9-2571; the quotes themselves
 * load apart, in `useClassChangeFeeQuotes`, so they never hold up the list). Split out of
 * `MoveUpRequestsTab` so the list stays one component.
 */
import {
  getPendingMoveUpRequests,
  getClassesWithCapacity,
  type ClassWithCapacity,
} from '@/services/database/day-of-operations';
import { getTrialsByShow } from '@/services/database/trials';
import {
  getClassChangeRequestDetails,
  getRequestedClassesByIds,
  type ClassChangeFeeQuote,
  type ClassChangeRequestDetails,
  type RequestedClassFacts,
} from '@/services/database/entries/classChangeRequests';
import { onlineManager } from '@tanstack/react-query';
import { hasShowEntriesSynced } from '@/services/replication/entriesShowSyncState';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import {
  classChangeFeeDifference,
  secretaryFeeDifferenceText,
} from '@/features/show-map/classChangeFeeDifference';

export interface MoveUpRequest {
  id: string;
  class_id: string | null;
  trial_id: string | null;
  entry_status: string | null;
  jump_height: string | null;
  special_requests: string | null;
  created_at: string | null;
  updated_at: string | null;
  handler: string | null;
  armband: string | null;
  dog: {
    id: string;
    name: string;
    call_name: string | null;
  } | null;
  class: {
    id: string;
    name: string;
    class_number: string | null;
    trial_id: string;
  } | null;
}

/** Everything one load of the list reads, applied to state in one place. */
export interface ListData {
  requests: MoveUpRequest[] | null;
  classes: ClassWithCapacity[] | null;
  trials: ReadonlyArray<Record<string, unknown>> | null;
  /** The stored class asked for, by entry id; null when it could not be read. */
  details: Record<string, ClassChangeRequestDetails> | null;
  /** Name and trial of each class asked for, read apart from capacity. */
  requestedClasses: Record<string, RequestedClassFacts>;
}

export async function readListData(showId: string): Promise<ListData> {
  const [requestsResult, classesResult, trialsResult] = await Promise.all([
    getPendingMoveUpRequests(showId),
    getClassesWithCapacity(showId),
    getTrialsByShow(showId),
  ]);
  const requests = requestsResult.error ? null : (requestsResult.data as MoveUpRequest[]);

  let details: ListData['details'] = null;
  let requestedClasses: ListData['requestedClasses'] = {};
  if (requests) {
    try {
      details = await getClassChangeRequestDetails(requests.map(request => request.id));
      const targetIds = [
        ...new Set(Object.values(details).flatMap(d => (d.targetClassId ? [d.targetClassId] : []))),
      ];
      requestedClasses = await getRequestedClassesByIds(targetIds);
    } catch {
      details = null;
    }
  }
  return {
    requests,
    classes: classesResult.error ? null : classesResult.data,
    trials: trialsResult.error
      ? null
      : (trialsResult.data as ReadonlyArray<Record<string, unknown>>),
    details,
    requestedClasses,
  };
}

/**
 * How long the tab keeps its spinner up waiting for a cold show's sync before it
 * shows the error card. `onlineManager` trusts the browser's online flag, which
 * stays true on stalled venue wifi, so the wait needs its own end.
 */
export const COLD_SYNC_WAIT_MS = 30_000;

/**
 * A never-synced show's first read can lose the 3 s race against its own sync
 * (MYK9-2668). That is still loading, not a failure, so a failed first read on a
 * show that had not synced before it is given one more read:
 *
 * - The sync finished while the first read was still settling (it waits 3 s for
 *   the sync, then the classes and trials reads finish): read again now
 *   (MYK9-2781, Regression run 47470847433, where the show showed as saved on
 *   the device while the tab kept the error card).
 * - Online and still not synced: `sync` joins the sync already running for the
 *   show, so wait for it (at most COLD_SYNC_WAIT_MS) and read once more.
 *
 * Offline, a show that had already synced, a failed or slow sync, and a failed
 * second read all keep the error card with Try again; the tab then re-reads
 * quietly by itself (`useListLoadRecovery`). One wait and one re-read here,
 * never a loop.
 */
export async function readListDataWhenSynced(showId: string): Promise<ListData> {
  const syncedBefore = await hasShowEntriesSynced(showId);
  const first = await readListData(showId);
  if (first.requests !== null || syncedBefore) return first;
  if (await hasShowEntriesSynced(showId)) return readListData(showId);
  if (!onlineManager.isOnline()) return first;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<false>(resolve => {
    timer = setTimeout(() => resolve(false), COLD_SYNC_WAIT_MS);
  });
  const synced = await Promise.race([
    replicatedEntriesTable.sync(showId).then(
      result => result.success === true,
      () => false
    ),
    deadline,
  ]).finally(() => clearTimeout(timer));
  return synced ? readListData(showId) : first;
}

/**
 * "Exhibitor owes the club $5.00" / "The club owes the exhibitor $5.00" from the
 * server's quote, by the same helper the exhibitor's sheet reads. Null when the
 * fees match or the quote is missing or unpriced (never "$0").
 */
export function requestFeeNote(quote: ClassChangeFeeQuote | undefined): string | null {
  return quote
    ? secretaryFeeDifferenceText(classChangeFeeDifference(quote.fromFee, quote.toFee))
    : null;
}
