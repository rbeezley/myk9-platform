/**
 * What one load of the Class changes list reads (MYK9-1978), and the fee
 * difference each request line shows (MYK9-2571). Split out of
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
  type ClassChangeRequestDetails,
  type RequestedClassFacts,
} from '@/services/database/entries/classChangeRequests';
import { replicatedShowsTable } from '@/services/replication';
import {
  classChangeFeeDifference,
  effectiveClassFee,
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
  /** `shows.pre_entry_fee` from the replicated show; null when unknown. */
  showPreEntryFee: number | null;
}

async function readShowPreEntryFee(showId: string): Promise<number | null> {
  try {
    return (await replicatedShowsTable.getShowById(showId))?.preEntryFee ?? null;
  } catch {
    return null;
  }
}

export async function readListData(showId: string): Promise<ListData> {
  const [requestsResult, classesResult, trialsResult, showPreEntryFee] = await Promise.all([
    getPendingMoveUpRequests(showId),
    getClassesWithCapacity(showId),
    getTrialsByShow(showId),
    readShowPreEntryFee(showId),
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
    showPreEntryFee,
  };
}

/**
 * "Exhibitor owes the club $5.00" / "The club owes the exhibitor $5.00" for one
 * request, by the same helper the exhibitor's sheet reads. Null when the fees
 * match or either class's fee is unknown (never "$0").
 */
export function requestFeeNote(
  classes: readonly ClassWithCapacity[],
  fromClassId: string | null | undefined,
  toClassId: string | null | undefined,
  showPreEntryFee: number | null
): string | null {
  const fee = (classId: string | null | undefined) => {
    const cls = classId ? classes.find(c => c.id === classId) : undefined;
    return cls ? effectiveClassFee(showPreEntryFee, cls.entry_fee) : null;
  };
  return secretaryFeeDifferenceText(classChangeFeeDifference(fee(fromClassId), fee(toClassId)));
}
