/**
 * MYK9-1978: the exhibitor's class change request, from the app.
 *
 * Two SECURITY DEFINER functions (migration 20261114201300) own the writes:
 * `request_own_entry_class_change` and `cancel_own_entry_class_change`. Both are
 * ONLINE ONLY by design. They are awaited and never queued through the mutation
 * manager, because a request the server refused must not look sent. The read of
 * the stored target and reason is a direct, online read for the same reason: the
 * entry-results views the replica is built from do not carry those columns, and
 * a request can only be made, answered or taken back online.
 *
 * Nothing here moves an entry or any money. Accepting is the secretary's act.
 */
import { supabase } from '../supabaseClient';

export const CLASS_CHANGE_REASONS = ['finished_level', 'wrong_level', 'wrong_section'] as const;
export type ClassChangeReason = (typeof CLASS_CHANGE_REASONS)[number];

/** The reason, in the words an exhibitor and a secretary both read. */
export const CLASS_CHANGE_REASON_LABELS: Record<ClassChangeReason, string> = {
  finished_level: 'Finished this level',
  wrong_level: 'Entered the wrong level',
  wrong_section: 'Wrong section',
};

/** The reason as it reads in a sentence after "Reason:". */
export function classChangeReasonLabel(reason: string | null | undefined): string | null {
  return reason && reason in CLASS_CHANGE_REASON_LABELS
    ? CLASS_CHANGE_REASON_LABELS[reason as ClassChangeReason]
    : null;
}

export interface ClassChangeFailure {
  code?: string | undefined;
  hint?: string | undefined;
  message?: string | undefined;
}

export interface ClassChangeResult {
  error: ClassChangeFailure | null;
}

export async function requestClassChange(input: {
  entryId: string;
  targetClassId: string;
  reason: ClassChangeReason;
}): Promise<ClassChangeResult> {
  const { error } = await supabase.rpc('request_own_entry_class_change', {
    p_entry_id: input.entryId,
    p_target_class_id: input.targetClassId,
    p_reason: input.reason,
  });
  return { error: error ?? null };
}

export async function cancelClassChange(entryId: string): Promise<ClassChangeResult> {
  const { error } = await supabase.rpc('cancel_own_entry_class_change', {
    p_entry_id: entryId,
  });
  return { error: error ?? null };
}

export interface ClassChangeRequestDetails {
  entryId: string;
  targetClassId: string | null;
  reason: string | null;
  requestedAt: string | null;
}

/**
 * The stored target class, reason and time for each entry that has a waiting
 * request. Throws on a read failure: an unread request is not "no target".
 */
export async function getClassChangeRequestDetails(
  entryIds: readonly string[]
): Promise<Record<string, ClassChangeRequestDetails>> {
  if (entryIds.length === 0) return {};
  const { data, error } = await supabase
    .from('entries')
    .select('id, class_change_target_class_id, class_change_reason, class_change_requested_at')
    .in('id', [...entryIds]);
  if (error) throw error;
  return Object.fromEntries(
    (data ?? []).map(row => [
      row.id,
      {
        entryId: row.id,
        targetClassId: row.class_change_target_class_id,
        reason: row.class_change_reason,
        requestedAt: row.class_change_requested_at,
      },
    ])
  );
}

/** The class asked for: its name, and the trial it is in (MYK9-2129). */
export interface RequestedClassFacts {
  name: string;
  trialId: string | null;
}

/**
 * Name and trial of each class asked for, read on their own so the request line
 * can name the requested trial even when the show's capacity read fails.
 */
export async function getRequestedClassesByIds(
  classIds: readonly string[]
): Promise<Record<string, RequestedClassFacts>> {
  if (classIds.length === 0) return {};
  const { data, error } = await supabase
    .from('classes')
    .select('id, name, trial_id')
    .in('id', [...classIds]);
  if (error) throw error;
  return Object.fromEntries(
    (data ?? []).map(row => [row.id, { name: row.name, trialId: row.trial_id ?? null }])
  );
}

/** A class's display name by id, for the line that names the class asked for. */
export async function getClassNamesByIds(
  classIds: readonly string[]
): Promise<Record<string, string>> {
  const classes = await getRequestedClassesByIds(classIds);
  return Object.fromEntries(Object.entries(classes).map(([id, facts]) => [id, facts.name]));
}

/** What the server quotes for one asked-for class (MYK9-2571); a null fee is unknown. */
export interface ClassChangeFeeQuote {
  fromFee: number | null;
  toFee: number | null;
}

// The generated Database types gain this RPC at the post-push types regen; a
// narrow client keeps the call typed until then (useMyEntryQueuePlaces).
interface QuoteFeesRpcClient {
  rpc(
    functionName: 'quote_class_change_fees',
    args: { p_entry_id: string; p_to_class_ids: string[] }
  ): Promise<{ data: unknown; error: unknown }>;
  rpc(
    functionName: 'quote_class_change_fees_batch',
    args: { p_entry_ids: string[]; p_to_class_ids: string[] }
  ): Promise<{ data: unknown; error: unknown }>;
}

function feeOrNull(value: unknown): number | null {
  const fee = typeof value === 'string' ? Number(value) : value;
  return typeof fee === 'number' && Number.isFinite(fee) && fee > 0 ? fee : null;
}

/**
 * The fee this entry would be charged in its current class and in each asked-for
 * class, priced by the server (`quote_class_change_fees`): `private.price_entry_fee`
 * with the tier of the entry's money root, day-of and junior included. Display
 * only. A class missing from the result is unknown. Throws on a failed call.
 */
export async function quoteClassChangeFees(
  entryId: string,
  toClassIds: readonly string[]
): Promise<Record<string, ClassChangeFeeQuote>> {
  if (toClassIds.length === 0) return {};
  const { data, error } = await (supabase as unknown as QuoteFeesRpcClient).rpc(
    'quote_class_change_fees',
    { p_entry_id: entryId, p_to_class_ids: [...toClassIds] }
  );
  if (error) throw error;
  const quotes: Record<string, ClassChangeFeeQuote> = {};
  for (const row of Array.isArray(data) ? data : []) {
    const {
      to_class_id: classId,
      from_fee: fromFee,
      to_fee: toFee,
    } = (row ?? {}) as {
      to_class_id?: unknown;
      from_fee?: unknown;
      to_fee?: unknown;
    };
    if (typeof classId === 'string') {
      quotes[classId] = { fromFee: feeOrNull(fromFee), toFee: feeOrNull(toFee) };
    }
  }
  return quotes;
}

/** One (entry, asked-for class) pair for the batch quote. */
export interface ClassChangeFeePair {
  entryId: string;
  toClassId: string;
}

/** The lookup key the batch answer is keyed by. */
export const classChangeFeePairKey = (entryId: string, toClassId: string) =>
  `${entryId}:${toClassId}`;

/** The most pairs `quote_class_change_fees_batch` takes in one call (it raises 22023 above). */
export const CLASS_CHANGE_FEE_BATCH_LIMIT = 200;

/**
 * The server's quote for many requests (`quote_class_change_fees_batch`, the
 * single-entry quote per pair), in calls of at most {@link CLASS_CHANGE_FEE_BATCH_LIMIT}
 * pairs, keyed by {@link classChangeFeePairKey}. A pair missing from the result is
 * unknown. Throws if any call fails.
 */
export async function quoteClassChangeFeesBatch(
  pairs: readonly ClassChangeFeePair[]
): Promise<Record<string, ClassChangeFeeQuote>> {
  const quotes: Record<string, ClassChangeFeeQuote> = {};
  for (let start = 0; start < pairs.length; start += CLASS_CHANGE_FEE_BATCH_LIMIT) {
    Object.assign(
      quotes,
      await quoteOneBatch(pairs.slice(start, start + CLASS_CHANGE_FEE_BATCH_LIMIT))
    );
  }
  return quotes;
}

async function quoteOneBatch(
  pairs: readonly ClassChangeFeePair[]
): Promise<Record<string, ClassChangeFeeQuote>> {
  const { data, error } = await (supabase as unknown as QuoteFeesRpcClient).rpc(
    'quote_class_change_fees_batch',
    {
      p_entry_ids: pairs.map(pair => pair.entryId),
      p_to_class_ids: pairs.map(pair => pair.toClassId),
    }
  );
  if (error) throw error;
  const quotes: Record<string, ClassChangeFeeQuote> = {};
  for (const row of Array.isArray(data) ? data : []) {
    const {
      entry_id: entryId,
      to_class_id: classId,
      from_fee: fromFee,
      to_fee: toFee,
    } = (row ?? {}) as {
      entry_id?: unknown;
      to_class_id?: unknown;
      from_fee?: unknown;
      to_fee?: unknown;
    };
    if (typeof entryId === 'string' && typeof classId === 'string') {
      quotes[classChangeFeePairKey(entryId, classId)] = {
        fromFee: feeOrNull(fromFee),
        toFee: feeOrNull(toFee),
      };
    }
  }
  return quotes;
}
