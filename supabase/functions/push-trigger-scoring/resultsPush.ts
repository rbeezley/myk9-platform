/**
 * The class-level "Results Posted" push (MYK9-737), minus the IO.
 *
 * The classes trigger (trg_notify_class_results_push) queues ONE pending row
 * per class in private.class_results_push when the class is done and its
 * qualification results are visible, and posts the class here; the
 * class-results-push-retry cron re-posts a row that is still pending five
 * minutes later. pg_net never tells the database whether a post landed, so
 * this function owns the outcome:
 *
 *   1. begin_class_results_push leases the pending row (or reports the class
 *      held, or returns nothing: already sent/failed, or another invocation
 *      holds the lease). Nothing is sent without a lease.
 *   2. Send to every recipient not already in delivered_to.
 *   3. finish_class_results_push records 'sent' only AFTER every send
 *      succeeded; any failure records 'error' with last_error and leaves the
 *      row pending for the retry, remembering who was reached.
 *
 * At-least-once: a crash between a send and step 3 leaves the row pending and
 * the retry sends again. Marking sent first would be at-most-once, which is
 * the lost push this replaces.
 */

import type { PushSendOutcome } from './resultsPushSend.ts';

export interface ResultsPushTarget {
  classId: string;
  className: string | null;
}

interface AuthLink {
  auth_user_id?: string | null;
}

export interface ScoredEntryAudienceRow {
  dog?: {
    call_name?: string | null;
    owner?: AuthLink | null;
    co_owner?: AuthLink | null;
  } | null;
  handler?: AuthLink | null;
}

export interface ResultsPushPayload {
  type: 'results_posted';
  title: string;
  body: string;
  priority: 'normal';
}

/** What begin_class_results_push returned. */
export type ResultsPushLease =
  | { outcome: 'leased'; claimToken: string; deliveredTo: string[] }
  | { outcome: 'held' }
  | { outcome: 'none' };

export interface ResultsPushDeps {
  begin(classId: string): Promise<ResultsPushLease>;
  /** One row per announceable entry (public.class_results_push_audience). */
  readScoredEntries(classId: string): Promise<ScoredEntryAudienceRow[]>;
  /** Every recipient in one batch; the answer is per person (resultsPushSend.ts). */
  sendPushes(
    messages: ReadonlyMap<string, ResultsPushPayload>
  ): Promise<ReadonlyMap<string, PushSendOutcome>>;
  finish(
    classId: string,
    claimToken: string,
    outcome: 'sent' | 'error' | 'held',
    deliveredTo: string[],
    error: string | null
  ): Promise<void>;
}

export type ResultsPushResult =
  | { status: 'not_pending' }
  | { status: 'results_held' }
  | { status: 'no_users_to_notify' }
  | { status: 'push_sent'; recipients: number }
  | { status: 'push_failed'; failed: number; recipients: number; error: string };

/** The class the trigger announced, or null for anything else. */
export function parseResultsPushPayload(payload: unknown): ResultsPushTarget | null {
  const body = payload as { table?: unknown; record?: { id?: unknown; name?: unknown } } | null;
  if (body?.table !== 'classes') return null;
  const id = body.record?.id;
  if (typeof id !== 'string' || id === '') return null;
  const name = body.record?.name;
  return { classId: id, className: typeof name === 'string' && name !== '' ? name : null };
}

/** Normalizes the begin_class_results_push RPC rows. Anything unexpected sends nothing. */
export function parseLease(rows: unknown): ResultsPushLease {
  if (!Array.isArray(rows) || rows.length !== 1) return { outcome: 'none' };
  const row = rows[0] as {
    outcome?: unknown;
    claim_token?: unknown;
    delivered_to?: unknown;
  } | null;
  if (row?.outcome === 'held') return { outcome: 'held' };
  if (row?.outcome !== 'leased' || typeof row.claim_token !== 'string' || row.claim_token === '') {
    return { outcome: 'none' };
  }
  const delivered = Array.isArray(row.delivered_to)
    ? row.delivered_to.filter((id): id is string => typeof id === 'string')
    : [];
  return { outcome: 'leased', claimToken: row.claim_token, deliveredTo: delivered };
}

/**
 * Maps public.class_results_push_audience rows (flat: dog_call_name,
 * owner_/co_owner_/handler_auth_user_id) to the grouping input. Rows that are
 * not objects are dropped; a row with no account still counts as a result.
 */
export function audienceRowsFromRpc(rows: unknown): ScoredEntryAudienceRow[] {
  if (!Array.isArray(rows)) return [];
  const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
  return rows
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map(row => ({
      dog: {
        call_name: text(row.dog_call_name),
        owner: { auth_user_id: text(row.owner_auth_user_id) },
        co_owner: { auth_user_id: text(row.co_owner_auth_user_id) },
      },
      handler: { auth_user_id: text(row.handler_auth_user_id) },
    }));
}

/** Auth user id → that person's scored dogs in the class, in entry order, once each. */
export function groupResultsRecipients(
  entries: readonly ScoredEntryAudienceRow[]
): Map<string, string[]> {
  const recipients = new Map<string, string[]>();
  for (const entry of entries) {
    const dogName = entry.dog?.call_name || 'Your dog';
    const audience = [
      entry.dog?.owner?.auth_user_id,
      entry.dog?.co_owner?.auth_user_id,
      entry.handler?.auth_user_id,
    ];
    for (const authUserId of new Set(audience)) {
      if (!authUserId) continue;
      const dogs = recipients.get(authUserId) ?? [];
      if (!dogs.includes(dogName)) dogs.push(dogName);
      recipients.set(authUserId, dogs);
    }
  }
  return recipients;
}

export function buildResultsPushPayload(
  dogNames: readonly string[],
  className: string | null
): ResultsPushPayload {
  return {
    type: 'results_posted',
    title: 'Results Posted',
    body: `${dogNames.join(', ')} — ${className ?? 'a class'}`,
    priority: 'normal',
  };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * One attempt for one class. Throws only when recording the outcome itself
 * fails; the lease then lapses and the retry takes the row again.
 */
export async function runResultsPush(
  deps: ResultsPushDeps,
  target: ResultsPushTarget
): Promise<ResultsPushResult> {
  const lease = await deps.begin(target.classId);
  if (lease.outcome === 'none') return { status: 'not_pending' };
  if (lease.outcome === 'held') return { status: 'results_held' };

  const alreadyDelivered = new Set(lease.deliveredTo);
  let entries: ScoredEntryAudienceRow[];
  try {
    entries = await deps.readScoredEntries(target.classId);
  } catch (err) {
    const error = `audience resolution failed: ${errorMessage(err)}`;
    await deps.finish(target.classId, lease.claimToken, 'error', [], error);
    return { status: 'push_failed', failed: 0, recipients: 0, error };
  }

  // No announceable result (they went away after the lease, or the class is no
  // longer due: class_results_push_audience re-checks the release gate): never
  // spend the class's one push on nothing. 'held' deletes the row and the
  // retry cron's sweep re-queues the class once it has results again.
  if (entries.length === 0) {
    await deps.finish(target.classId, lease.claimToken, 'held', [], null);
    return { status: 'results_held' };
  }

  const recipients = [...groupResultsRecipients(entries)].filter(
    ([userId]) => !alreadyDelivered.has(userId)
  );

  // Results exist but nobody is left to tell (all reached, or no accounts):
  // success.
  if (recipients.length === 0) {
    await deps.finish(target.classId, lease.claimToken, 'sent', [], null);
    return alreadyDelivered.size > 0
      ? { status: 'push_sent', recipients: 0 }
      : { status: 'no_users_to_notify' };
  }

  let sends: ReadonlyMap<string, PushSendOutcome>;
  try {
    sends = await deps.sendPushes(
      new Map(
        recipients.map(([userId, dogNames]) => [
          userId,
          buildResultsPushPayload(dogNames, target.className),
        ])
      )
    );
  } catch (err) {
    const error = `send failed: ${errorMessage(err)}`;
    await deps.finish(target.classId, lease.claimToken, 'error', [], error);
    return {
      status: 'push_failed',
      failed: recipients.length,
      recipients: recipients.length,
      error,
    };
  }
  const outcomes = recipients.map(([userId]) => sends.get(userId)?.kind ?? 'failed');
  // Done for a user = nothing more can be delivered to them. Only these go in
  // delivered_to, so a retry skips them and reaches everyone else.
  const done = recipients.filter((_, i) => outcomes[i] !== 'failed').map(([userId]) => userId);
  const failed = outcomes.filter(kind => kind === 'failed').length;
  const gone = outcomes.filter(kind => kind === 'gone').length;
  const goneNote =
    gone > 0
      ? `${gone} ${gone === 1 ? 'recipient has' : 'recipients have'} only expired subscriptions`
      : null;

  if (failed === 0) {
    await deps.finish(target.classId, lease.claimToken, 'sent', done, goneNote);
    return { status: 'push_sent', recipients: done.length };
  }

  const error = [`${failed}/${recipients.length} recipients failed`, goneNote]
    .filter(Boolean)
    .join('; ');
  await deps.finish(target.classId, lease.claimToken, 'error', done, error);
  return { status: 'push_failed', failed, recipients: recipients.length, error };
}
