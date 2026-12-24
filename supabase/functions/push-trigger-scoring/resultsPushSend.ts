/**
 * The send step of the "Results Posted" push (MYK9-3461): one batched
 * subscription read, then in-process sends through the shared fanout, with the
 * result reported per PERSON because delivered_to (and so the retry) is per
 * person.
 */

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import {
  loadPushSubscriptions,
  sendWebPushBatch,
  type PushDeviceOutcome,
  type WebPushSender,
} from '../_shared/pushFanout.ts';

/**
 * What the batch achieved for one person:
 *   delivered        at least one of their subscriptions accepted the push
 *   no_subscriptions they have none, so there is nothing to deliver
 *   gone             every subscription failed permanently (404/410: the batch
 *                    deletes those), so nothing more can be delivered
 *   failed           anything else: a subscription failed for a reason that may
 *                    pass, or the send deadline passed before it was tried; the
 *                    retry reaches them
 * The first three are done for that person; only `failed` keeps the class pending.
 */
export type PushSendOutcome = { kind: 'delivered' | 'no_subscriptions' | 'gone' | 'failed' };

// INTENT: a person counts as delivered once ANY of their subscriptions
// accepted the push, even if another device failed transiently. Delivery is
// tracked per person (delivered_to holds auth user ids), so retrying that
// person would re-send to the device that already got it. All subscriptions
// expired (404/410) = done, nothing more can be delivered; all failed
// transiently = not delivered, and the retry reaches them. Owner decision:
// Richard, 2026-09-25 (Codex round 6 on #2477). Per-device delivery tracking is
// MYK9-777; change this rule only as part of that.
function outcomeFor(devices: readonly PushDeviceOutcome[]): PushSendOutcome {
  if (devices.length === 0) return { kind: 'no_subscriptions' };
  if (devices.includes('sent')) return { kind: 'delivered' };
  if (devices.every(device => device === 'expired')) return { kind: 'gone' };
  return { kind: 'failed' };
}

/**
 * Sends each person their own payload to every device they have. Throws when
 * the subscription read fails, before anything is sent.
 */
export async function sendResultsPushes(
  webpush: WebPushSender,
  supabase: SupabaseClient,
  messages: ReadonlyMap<string, unknown>
): Promise<Map<string, PushSendOutcome>> {
  const subscriptions = await loadPushSubscriptions(supabase, [...messages.keys()]);
  const devices = new Map<string, PushDeviceOutcome[]>();
  await sendWebPushBatch(
    webpush,
    supabase,
    subscriptions,
    userId => {
      const payload = messages.get(userId);
      return payload === undefined ? null : JSON.stringify(payload);
    },
    {
      label: 'push-trigger-scoring',
      onOutcome(userId, outcome) {
        devices.set(userId, [...(devices.get(userId) ?? []), outcome]);
      },
    }
  );
  return new Map(
    [...messages.keys()].map(userId => [userId, outcomeFor(devices.get(userId) ?? [])])
  );
}
