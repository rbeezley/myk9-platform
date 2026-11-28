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
  quoteClassChangeFees,
  type ClassChangeFeeQuote,
  type ClassChangeRequestDetails,
  type RequestedClassFacts,
} from '@/services/database/entries/classChangeRequests';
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
  /** The server's fee quote for the class asked for, by entry id; absent is unknown. */
  feeQuotes: Record<string, ClassChangeFeeQuote>;
}

/**
 * One quote per request for the class it asks for (MYK9-2571). A failed quote
 * leaves that request out, so its line shows no fee rather than a guess.
 */
async function readFeeQuotes(
  details: Record<string, ClassChangeRequestDetails>
): Promise<ListData['feeQuotes']> {
  const asked = Object.values(details).filter(d => d.targetClassId);
  const quoted = await Promise.all(
    asked.map(async ({ entryId, targetClassId }) => {
      try {
        const quote = (await quoteClassChangeFees(entryId, [targetClassId as string]))[
          targetClassId as string
        ];
        return quote ? ([entryId, quote] as const) : null;
      } catch {
        return null;
      }
    })
  );
  return Object.fromEntries(quoted.filter(q => q !== null));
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
  let feeQuotes: ListData['feeQuotes'] = {};
  if (requests) {
    try {
      details = await getClassChangeRequestDetails(requests.map(request => request.id));
      const targetIds = [
        ...new Set(Object.values(details).flatMap(d => (d.targetClassId ? [d.targetClassId] : []))),
      ];
      [requestedClasses, feeQuotes] = await Promise.all([
        getRequestedClassesByIds(targetIds),
        readFeeQuotes(details),
      ]);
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
    feeQuotes,
  };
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
