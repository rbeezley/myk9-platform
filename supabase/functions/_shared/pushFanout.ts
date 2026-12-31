// supabase/functions/_shared/pushFanout.ts
//
// In-process web-push fanout for the push-trigger-* webhooks (MYK9-1372).
//
// WHY THIS EXISTS: class-status and run-proximity used to call
// `send-push-notification` once per recipient. Each call is a function
// invocation plus a `push_subscriptions` read, so a 500-dog class start cost
// ~N invocations and ~N reads. This module reads every recipient's
// subscriptions in ceil(N / chunk) queries and sends from the calling function.
//
// PER-DEVICE DELIVERY (MYK9-777): every subscription of a user is sent to. The
// announcement trigger deliberately dedupes to one device per account; that
// choice is NOT shared here, so nothing in this module dedupes.
//
// The web-push client is a parameter so this module stays free of `npm:`
// runtime imports and unit-testable with a fake.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import { assertAudienceQuerySucceeded } from './fanoutErrors.ts';
import { endpointHostForLog, isPushEndpointRefused, sendGuardedNotification } from './pushSend.ts';

/** Chunk size for PostgREST `.in()` queries, to stay under URL length limits. */
export const PUSH_SUBSCRIPTION_CHUNK_SIZE = 100;

/**
 * Concurrent web-push sends per batch. Each send is a TLS round trip to a
 * third-party push service; 10 keeps a 500-device class under a few seconds
 * without opening hundreds of sockets in one isolate.
 */
export const PUSH_SEND_CONCURRENCY = 10;

/**
 * Stop STARTING sends after this long. Supabase documents a 150s request idle
 * timeout and a 400s wall-clock cap (paid plans; lower on free), which could
 * not be re-confirmed offline for this change, so the budget is deliberately
 * conservative. Time already spent before the batch (reads, audience
 * resolution) is not counted, hence the wide margin.
 */
export const PUSH_SEND_DEADLINE_MS = 90_000;

/**
 * Per-send socket timeout (web-push's `timeout` request option). The deadline
 * above only stops new sends from STARTING; without this a stalled push-service
 * connection would hold its worker past the platform cap and the batch would
 * die with no count and no TRUNCATED line. A timed-out send counts as failed.
 */
export const PUSH_SEND_TIMEOUT_MS = 10_000;

export interface PushSubscriptionRow {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** The slice of the `web-push` module this fanout uses. */
export interface WebPushSender {
  sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options?: { timeout?: number; TTL?: number }
  ): Promise<unknown>;
}

/** One payload for every recipient, or a per-recipient payload (`null` skips that user). */
export type PushPayloadSource = string | ((userId: string) => string | null);

/** What happened to one subscription; 'truncated' was never attempted. */
export type PushDeviceOutcome = 'sent' | 'failed' | 'expired' | 'truncated';

export interface PushBatchResult {
  /** Subscriptions the push service accepted. */
  sent: number;
  /** Subscriptions that rejected the push (includes the expired ones). */
  failed: number;
  /** Subscriptions rejected with 404/410 and deleted. */
  expired: number;
  /** Subscriptions not attempted because the payload function returned null. */
  skipped: number;
  /** Subscriptions never attempted because the send deadline passed. */
  truncated: number;
}

/**
 * Read the subscriptions of `userIds` in parallel chunks. Throws (HTTP 500,
 * fail-closed) when any chunk errors, because a partial audience would
 * silently drop recipients.
 */
export async function loadPushSubscriptions(
  supabase: SupabaseClient,
  userIds: readonly string[],
  { chunkSize = PUSH_SUBSCRIPTION_CHUNK_SIZE }: { chunkSize?: number } = {}
): Promise<PushSubscriptionRow[]> {
  const chunkQueries = [];
  for (let i = 0; i < userIds.length; i += chunkSize) {
    chunkQueries.push(
      supabase
        .from('push_subscriptions')
        .select('user_id, endpoint, p256dh, auth')
        .in('user_id', userIds.slice(i, i + chunkSize))
    );
  }

  const subscriptions: PushSubscriptionRow[] = [];
  for (const { data, error } of await Promise.all(chunkQueries)) {
    if (error) {
      console.error('pushFanout: subscription query failed for chunk', error.message);
      assertAudienceQuerySucceeded(error);
    }
    if (data) subscriptions.push(...(data as PushSubscriptionRow[]));
  }
  return subscriptions;
}

/**
 * Send to EVERY subscription given (no per-user dedupe), at most
 * `concurrency` at a time, then delete the endpoints the push service
 * reported gone (404/410) in one query. Individual send failures are counted,
 * never thrown. Once `deadlineMs` has elapsed no new send starts; the rest are
 * reported as `truncated` and logged at error level.
 */
export async function sendWebPushBatch(
  webpush: WebPushSender,
  supabase: SupabaseClient,
  subscriptions: readonly PushSubscriptionRow[],
  payload: PushPayloadSource,
  {
    label,
    quiet = false,
    concurrency = PUSH_SEND_CONCURRENCY,
    deadlineMs = PUSH_SEND_DEADLINE_MS,
    now = Date.now,
    onOutcome,
    ttlSeconds,
  }: {
    label: string;
    quiet?: boolean;
    concurrency?: number;
    deadlineMs?: number;
    now?: () => number;
    /** Called once per subscription, for callers that account per person. */
    onOutcome?: (userId: string, outcome: PushDeviceOutcome) => void;
    /** How long the push service may hold the message; omitted = its default (weeks). */
    ttlSeconds?: number;
  }
): Promise<PushBatchResult> {
  const payloadFor = typeof payload === 'function' ? payload : () => payload;
  const result: PushBatchResult = { sent: 0, failed: 0, expired: 0, skipped: 0, truncated: 0 };
  const expiredEndpoints: string[] = [];
  const startedAt = now();
  let next = 0;

  const worker = async () => {
    while (next < subscriptions.length) {
      const sub = subscriptions[next++];
      if (now() - startedAt >= deadlineMs) {
        result.truncated++;
        onOutcome?.(sub.user_id, 'truncated');
        continue;
      }
      try {
        // Inside the try: one recipient's payload error must not reject the
        // whole pool (Promise.all) and skip the expired-endpoint cleanup.
        const body = payloadFor(sub.user_id);
        if (body === null) {
          result.skipped++;
          continue;
        }
        await sendGuardedNotification(
          webpush,
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          body,
          {
            timeout: PUSH_SEND_TIMEOUT_MS,
            ...(ttlSeconds === undefined ? {} : { TTL: ttlSeconds }),
          }
        );
        result.sent++;
        onOutcome?.(sub.user_id, 'sent');
      } catch (err: unknown) {
        result.failed++;
        const statusCode = (err as { statusCode?: number }).statusCode;
        const gone = statusCode === 410 || statusCode === 404;
        if (gone) expiredEndpoints.push(sub.endpoint);
        onOutcome?.(sub.user_id, gone ? 'expired' : 'failed');
        if (isPushEndpointRefused(err)) {
          console.error(`${label}: push refused: ${err.message}`);
        } else {
          console.error(
            `${label}: push failed for ${endpointHostForLog(sub.endpoint)}:`,
            (err as Error).message
          );
        }
      }
    }
  };

  const workerCount = Math.max(1, Math.min(concurrency, subscriptions.length));
  await Promise.all(Array.from({ length: workerCount }, worker));

  if (expiredEndpoints.length > 0) {
    await supabase.from('push_subscriptions').delete().in('endpoint', expiredEndpoints);
    result.expired = expiredEndpoints.length;
  }

  const elapsedMs = now() - startedAt;
  const summary = `${label}: sent=${result.sent}/${subscriptions.length} failed=${result.failed} expired=${result.expired} skipped=${result.skipped} truncated=${result.truncated} elapsedMs=${elapsedMs}`;
  if (isTruncatedPushBatch(result, subscriptions.length)) {
    console.error(`${summary} TRUNCATED: some recipients were not sent to`);
  } else if (!quiet) {
    console.log(summary);
  }
  return result;
}

/** True when the batch did not account for every subscription it was given. */
export function isTruncatedPushBatch(result: PushBatchResult, total: number): boolean {
  return result.truncated > 0 || result.sent + result.failed + result.skipped < total;
}
