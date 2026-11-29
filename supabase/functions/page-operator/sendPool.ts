// Bounded fan-out for page-operator (MYK9-2402). Up to SEND_CONCURRENCY devices at once,
// each send capped at DEVICE_TIMEOUT_MS by web-push, and no new send starts after the
// deadline: a device not reached in time is recorded as retryable ("not sent yet"), so
// the row stays due and the next sweep sends to it. The deadline keeps a worker well
// inside its 60-second lease (claim_operator_page), even when a push service hangs.

import type { PagePushPayload } from './pageMessage.ts';
import { classifyPushError, type EndpointOutcome, type EndpointOutcomes } from './pageOutcomes.ts';

/** A queued page or reminder is useless after an hour (the reminder comes at 30 minutes). */
export const PAGE_TTL_SECONDS = 3600;
export const DEVICE_TIMEOUT_MS = 5_000;
export const SEND_CONCURRENCY = 5;
/** From the claim; the 60-second lease leaves room for in-flight sends and the write. */
export const SEND_BUDGET_MS = 30_000;

export interface Subscription {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface SendOptions {
  ttlSeconds: number;
  timeoutMs: number;
}

export interface KeyedSubscription {
  sub: Subscription;
  key: string;
}

export interface SendResult {
  endpoints: EndpointOutcomes;
  goneEndpoints: string[];
  /** Devices not reached before the deadline (recorded as retryable). */
  notStarted: number;
}

export interface SendPoolDeps {
  send: (subscription: Subscription, payload: string, options: SendOptions) => Promise<void>;
  deleteSubscriptions: (endpoints: string[]) => Promise<void>;
  now: () => Date;
}

export async function sendAll(
  deps: SendPoolDeps,
  subscriptions: KeyedSubscription[],
  payload: PagePushPayload,
  ctx: { at: string; deadline: number }
): Promise<SendResult> {
  const body = JSON.stringify(payload);
  const options: SendOptions = { ttlSeconds: PAGE_TTL_SECONDS, timeoutMs: DEVICE_TIMEOUT_MS };
  const endpoints: EndpointOutcomes = {};
  const goneEndpoints: string[] = [];
  let notStarted = 0;
  let next = 0;

  const worker = async () => {
    for (let item = subscriptions[next++]; item; item = subscriptions[next++]) {
      const { sub, key } = item;
      if (deps.now().getTime() >= ctx.deadline) {
        endpoints[key] = { user: sub.user_id, status: 'retryable', code: null, at: ctx.at };
        notStarted += 1;
        continue;
      }
      let outcome: EndpointOutcome;
      try {
        await deps.send(sub, body, options);
        outcome = { user: sub.user_id, status: 'accepted', code: null, at: ctx.at };
      } catch (err) {
        const { status, code } = classifyPushError(err);
        outcome = { user: sub.user_id, status, code, at: ctx.at };
        if (status === 'gone') goneEndpoints.push(sub.endpoint);
      }
      endpoints[key] = outcome;
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(SEND_CONCURRENCY, subscriptions.length) }, worker)
  );
  if (goneEndpoints.length > 0) await deps.deleteSubscriptions(goneEndpoints);
  return { endpoints, goneEndpoints, notStarted };
}
