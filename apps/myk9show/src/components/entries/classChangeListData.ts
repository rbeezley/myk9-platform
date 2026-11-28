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
  getEntriesJuniorFeeDeclared,
  getRequestedClassesByIds,
  type ClassChangeRequestDetails,
  type RequestedClassFacts,
} from '@/services/database/entries/classChangeRequests';
import { replicatedShowsTable } from '@/services/replication';
import {
  classChangeFeeDifference,
  effectiveClassFee,
  entryFeeTier,
  entryJuniorFeeDeclared,
  secretaryFeeDifferenceText,
  type ClassChangeFeeShow,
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
  /** `entries.is_day_of_show`; null or absent is unknown. */
  is_day_of_show?: boolean | null;
  moved_from_entry_id?: string | null;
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
  /** The replicated show's fee columns; null when the show is not on this device. */
  showFees: ClassChangeFeeShow | null;
  /** `entries.junior_fee_declared` by entry id; a missing id is unknown. */
  juniorDeclared: Record<string, boolean>;
}

async function readShowFees(showId: string): Promise<ClassChangeFeeShow | null> {
  try {
    const show = await replicatedShowsTable.getShowById(showId);
    return show
      ? {
          preEntryFee: show.preEntryFee,
          dayOfShowFee: show.dayOfShowFee,
          juniorHandlerFee: show.juniorHandlerFee,
        }
      : null;
  } catch {
    return null;
  }
}

/** Unknown (empty) on a failed read, so every line shows no fee rather than a guess. */
async function readJuniorDeclared(requests: readonly MoveUpRequest[]) {
  const ids = requests.flatMap(r =>
    r.moved_from_entry_id ? [r.id, r.moved_from_entry_id] : [r.id]
  );
  try {
    return await getEntriesJuniorFeeDeclared([...new Set(ids)]);
  } catch {
    return {};
  }
}

export async function readListData(showId: string): Promise<ListData> {
  const [requestsResult, classesResult, trialsResult, showFees] = await Promise.all([
    getPendingMoveUpRequests(showId),
    getClassesWithCapacity(showId),
    getTrialsByShow(showId),
    readShowFees(showId),
  ]);
  const requests = requestsResult.error ? null : (requestsResult.data as MoveUpRequest[]);

  let details: ListData['details'] = null;
  let requestedClasses: ListData['requestedClasses'] = {};
  const juniorDeclared = requests ? await readJuniorDeclared(requests) : {};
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
    showFees,
    juniorDeclared,
  };
}

/**
 * "Exhibitor owes the club $5.00" / "The club owes the exhibitor $5.00" for one
 * request, by the same helper the exhibitor's sheet reads, with both classes
 * priced by the source entry's own tier (day-of, junior). Null when the fees
 * match or anything it needs is unknown (never "$0").
 */
export function requestFeeNote(
  request: MoveUpRequest,
  classes: readonly ClassWithCapacity[],
  toClassId: string | null | undefined,
  data: Pick<ListData, 'showFees' | 'juniorDeclared'>
): string | null {
  const tier = entryFeeTier(
    request.is_day_of_show,
    entryJuniorFeeDeclared(data.juniorDeclared, request.id, request.moved_from_entry_id)
  );
  const fee = (classId: string | null | undefined) => {
    const cls = classId ? classes.find(c => c.id === classId) : undefined;
    return cls ? effectiveClassFee(data.showFees, cls.entry_fee, tier) : null;
  };
  const fromClassId = request.class?.id ?? request.class_id;
  return secretaryFeeDifferenceText(classChangeFeeDifference(fee(fromClassId), fee(toClassId)));
}
