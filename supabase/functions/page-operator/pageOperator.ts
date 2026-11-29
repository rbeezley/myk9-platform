// page-operator's request logic (MYK9-2402). Deno-free: index.ts wires the Supabase
// client and web-push into PageOperatorDeps, and the tests pass fakes.
//
// Three modes:
//   page      the insert trigger, or cron-health-check retrying a pending/failed row, or a
//             paged row with a device still owed a retry.
//   reminder  cron-health-check, once, 30 minutes after paged_at.
//   test      a site admin's "Send a test alert to my phone": the caller's devices only.
// page and reminder authenticate with the push webhook secret (the trigger reads it from
// Vault as push_webhook_secret); test authenticates with the caller's own session.

import { HttpError } from '../_shared/http/responses.ts';
import { timingSafeEqual } from '../_shared/timingSafeEqual.ts';
import { buildPagePayload, type PagePushPayload } from './pageMessage.ts';
import {
  classifyPushError,
  countOutcomes,
  decidePageState,
  hasRetryableEndpoint,
  readEndpointOutcomes,
  shouldSendTo,
  type EndpointOutcome,
  type EndpointOutcomes,
  type PageCounts,
  type PageDetail,
  type PageState,
} from './pageOutcomes.ts';

export const MAX_PAGE_ATTEMPTS = 5;
export const REMINDER_AFTER_MS = 30 * 60_000;

export interface Subscription {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface UrgentAlert {
  id: string;
  urgent: boolean;
  page_kind: string | null;
  page_show_id: string | null;
  page_state: PageState | null;
  page_attempts: number;
  page_detail: unknown;
  paged_at: string | null;
  reminded_at: string | null;
  resolved_at: string | null;
}

export interface AlertPatch {
  page_state?: PageState;
  paged_at?: string;
  page_detail: PageDetail;
}

export interface PageOperatorDeps {
  webhookSecret: string | undefined;
  /** The auth user id behind a session token, or null when it is not a valid session. */
  verifyUser: (token: string) => Promise<string | null>;
  loadAlert: (id: string) => Promise<UrgentAlert | null>;
  /** Count one attempt, only if no other worker counted it first. */
  claimAttempt: (id: string, expectedAttempts: number) => Promise<boolean>;
  /** Stamp reminded_at, only on an open row not yet reminded. */
  claimReminder: (id: string, at: string) => Promise<boolean>;
  saveAlert: (id: string, patch: AlertPatch) => Promise<void>;
  /** Every site admin with an account (public.operator_page_recipients). */
  listRecipients: () => Promise<string[]>;
  listSubscriptions: (userIds: string[]) => Promise<Subscription[]>;
  deleteSubscriptions: (endpoints: string[]) => Promise<void>;
  /** The name of a show that still exists, or null. */
  showName: (showId: string) => Promise<string | null>;
  insertTest: (userId: string) => Promise<string>;
  saveTest: (id: string, counts: { accepted: number; failed: number }) => Promise<void>;
  send: (subscription: Subscription, payload: string) => Promise<void>;
  hashEndpoint: (endpoint: string) => Promise<string>;
  now: () => Date;
  log?: (message: string) => void;
}

export interface PageOperatorRequest {
  authorization: string | null;
  body: unknown;
}

export type PageOperatorResult =
  | { mode: 'page'; skipped: string }
  | { mode: 'page'; state: PageState; attempts: number; counts: PageCounts }
  | { mode: 'reminder'; skipped: string }
  | { mode: 'reminder'; counts: PageCounts }
  | { mode: 'test'; outcome: 'sent' | 'no_device' | 'failed'; sent: number; devices: number };

interface SendResult {
  endpoints: EndpointOutcomes;
  goneEndpoints: string[];
}

interface KeyedSubscription {
  sub: Subscription;
  key: string;
}

function keyAll(deps: PageOperatorDeps, subs: Subscription[]): Promise<KeyedSubscription[]> {
  return Promise.all(subs.map(async sub => ({ sub, key: await deps.hashEndpoint(sub.endpoint) })));
}

/** Send `payload` to each subscription in turn and record every outcome. */
async function sendAll(
  deps: PageOperatorDeps,
  subscriptions: KeyedSubscription[],
  payload: PagePushPayload,
  at: string
): Promise<SendResult> {
  const body = JSON.stringify(payload);
  const endpoints: EndpointOutcomes = {};
  const goneEndpoints: string[] = [];
  for (const { sub, key } of subscriptions) {
    let outcome: EndpointOutcome;
    try {
      await deps.send(sub, body);
      outcome = { user: sub.user_id, status: 'accepted', code: null, at };
    } catch (err) {
      const { status, code } = classifyPushError(err);
      outcome = { user: sub.user_id, status, code, at };
      if (status === 'gone') goneEndpoints.push(sub.endpoint);
    }
    endpoints[key] = outcome;
  }
  if (goneEndpoints.length > 0) await deps.deleteSubscriptions(goneEndpoints);
  return { endpoints, goneEndpoints };
}

function readMode(body: unknown): { mode: string | undefined; alertId: string | undefined } {
  const record = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return {
    mode: typeof record.mode === 'string' ? record.mode : undefined,
    alertId: typeof record.alert_id === 'string' ? record.alert_id : undefined,
  };
}

async function runPage(deps: PageOperatorDeps, alertId: string): Promise<PageOperatorResult> {
  const alert = await deps.loadAlert(alertId);
  if (!alert) throw new HttpError(404, 'Alert not found');
  if (!alert.urgent) return { mode: 'page', skipped: 'not_urgent' };
  if (alert.resolved_at) return { mode: 'page', skipped: 'resolved' };
  const previous = readEndpointOutcomes(alert.page_detail);
  // A paged row is done only when no device is still owed a retry.
  const wasPaged = alert.page_state === 'paged';
  if (alert.page_state === 'no_device' || (wasPaged && !hasRetryableEndpoint(previous))) {
    return { mode: 'page', skipped: 'settled' };
  }
  if (alert.page_attempts >= MAX_PAGE_ATTEMPTS) return { mode: 'page', skipped: 'attempts_used' };
  if (!(await deps.claimAttempt(alert.id, alert.page_attempts))) {
    return { mode: 'page', skipped: 'claimed_elsewhere' };
  }
  const attempts = alert.page_attempts + 1;
  const at = deps.now().toISOString();

  try {
    return await sendPage(deps, alert, previous, { attempts, at, wasPaged });
  } catch (err) {
    // The attempt is already counted; record that it broke, so the board and the next
    // sweep see a failed attempt rather than a row that looks like it is still sending.
    await recordBrokenAttempt(deps, alert, previous, at, wasPaged, err);
    throw err;
  }
}

async function sendPage(
  deps: PageOperatorDeps,
  alert: UrgentAlert,
  previous: EndpointOutcomes,
  ctx: { attempts: number; at: string; wasPaged: boolean }
): Promise<PageOperatorResult> {
  const { attempts, at, wasPaged } = ctx;
  const recipients = await deps.listRecipients();
  const subscriptions = recipients.length ? await deps.listSubscriptions(recipients) : [];

  const keyed = await keyAll(deps, subscriptions);
  // A paged row retries only the devices that failed with a retryable error: the page
  // already reached someone, so a device added since is not paged late.
  const toSend = keyed.filter(({ key }) =>
    wasPaged ? previous[key]?.status === 'retryable' : shouldSendTo(previous[key])
  );
  const showName = alert.page_show_id ? await deps.showName(alert.page_show_id) : null;
  const payload = buildPagePayload({
    mode: 'page',
    id: alert.id,
    kind: alert.page_kind,
    showName,
  });
  const sent = await sendAll(deps, toSend, payload, at);

  // Every live subscription's latest outcome; an acceptance stays recorded even after
  // its subscription is gone, because the device did take the page.
  const endpoints: EndpointOutcomes = {};
  for (const [key, outcome] of Object.entries(previous)) {
    if (outcome.status === 'accepted') endpoints[key] = outcome;
  }
  for (const { key } of keyed) {
    const outcome = sent.endpoints[key] ?? previous[key];
    if (outcome) endpoints[key] = outcome;
  }
  const state = decidePageState(endpoints);
  const counts = countOutcomes(endpoints, recipients.length);
  const detail: PageDetail = {
    ...counts,
    endpoints,
    last_attempt_at: at,
    ...(readReminder(alert.page_detail) ?? {}),
  };
  await deps.saveAlert(alert.id, {
    page_state: state,
    ...(state === 'paged' ? { paged_at: alert.paged_at ?? at } : {}),
    page_detail: detail,
  });
  deps.log?.(
    `page-operator: alert ${alert.id} attempt ${attempts} -> ${state} (accepted ${counts.accepted}, failed ${counts.failed}, gone ${counts.gone})`
  );
  return { mode: 'page', state, attempts, counts };
}

async function recordBrokenAttempt(
  deps: PageOperatorDeps,
  alert: UrgentAlert,
  previous: EndpointOutcomes,
  at: string,
  wasPaged: boolean,
  err: unknown
): Promise<void> {
  const detail: PageDetail = {
    ...countOutcomes(previous, count(alert.page_detail, 'recipients')),
    endpoints: previous,
    last_attempt_at: at,
    last_error: err instanceof Error ? err.message : String(err),
    ...(readReminder(alert.page_detail) ?? {}),
  };
  try {
    await deps.saveAlert(alert.id, {
      page_state: wasPaged ? 'paged' : 'failed',
      page_detail: detail,
    });
  } catch (saveErr) {
    console.error(`page-operator: could not record the broken attempt on ${alert.id}`, saveErr);
  }
}

function count(detail: unknown, key: string): number {
  const value = (detail as Record<string, unknown> | null)?.[key];
  return typeof value === 'number' && value >= 0 ? value : 0;
}

function readReminder(detail: unknown): { reminder: PageDetail['reminder'] } | null {
  const reminder = (detail as { reminder?: unknown } | null)?.reminder;
  return reminder && typeof reminder === 'object'
    ? { reminder: reminder as PageDetail['reminder'] }
    : null;
}

async function runReminder(deps: PageOperatorDeps, alertId: string): Promise<PageOperatorResult> {
  const alert = await deps.loadAlert(alertId);
  if (!alert) throw new HttpError(404, 'Alert not found');
  if (!alert.urgent || alert.resolved_at) return { mode: 'reminder', skipped: 'closed' };
  if (alert.page_state !== 'paged' || !alert.paged_at) {
    return { mode: 'reminder', skipped: 'not_paged' };
  }
  if (alert.reminded_at) return { mode: 'reminder', skipped: 'already_reminded' };
  const now = deps.now();
  if (now.getTime() - Date.parse(alert.paged_at) < REMINDER_AFTER_MS) {
    return { mode: 'reminder', skipped: 'too_soon' };
  }
  const at = now.toISOString();
  // Claimed before sending: one reminder, even when two sweeps overlap.
  if (!(await deps.claimReminder(alert.id, at))) {
    return { mode: 'reminder', skipped: 'claimed_elsewhere' };
  }

  const recipients = await deps.listRecipients();
  const subscriptions = recipients.length ? await deps.listSubscriptions(recipients) : [];
  const showName = alert.page_show_id ? await deps.showName(alert.page_show_id) : null;
  const payload = buildPagePayload({
    mode: 'reminder',
    id: alert.id,
    kind: alert.page_kind,
    showName,
  });
  const sent = await sendAll(deps, await keyAll(deps, subscriptions), payload, at);
  const counts = countOutcomes(sent.endpoints, recipients.length);
  const stored = (alert.page_detail ?? {}) as PageDetail;
  await deps.saveAlert(alert.id, { page_detail: { ...stored, reminder: { ...counts, at } } });
  deps.log?.(`page-operator: alert ${alert.id} reminder (accepted ${counts.accepted})`);
  return { mode: 'reminder', counts };
}

async function runTest(deps: PageOperatorDeps, token: string): Promise<PageOperatorResult> {
  const userId = await deps.verifyUser(token);
  if (!userId) throw new HttpError(401, 'Unauthorized');
  const recipients = await deps.listRecipients();
  if (!recipients.includes(userId)) throw new HttpError(403, 'Only a site admin can send this');

  const subscriptions = await deps.listSubscriptions([userId]);
  if (subscriptions.length === 0) {
    return { mode: 'test', outcome: 'no_device', sent: 0, devices: 0 };
  }
  const testId = await deps.insertTest(userId);
  const at = deps.now().toISOString();
  const payload = buildPagePayload({ mode: 'test', id: testId, kind: 'test' });
  const sent = await sendAll(deps, await keyAll(deps, subscriptions), payload, at);
  const counts = countOutcomes(sent.endpoints, 1);
  await deps.saveTest(testId, { accepted: counts.accepted, failed: counts.failed });

  if (counts.accepted > 0) {
    return { mode: 'test', outcome: 'sent', sent: counts.accepted, devices: counts.devices };
  }
  // Every subscription was expired at the push service: nothing is set up any more.
  if (counts.devices === 0) return { mode: 'test', outcome: 'no_device', sent: 0, devices: 0 };
  return { mode: 'test', outcome: 'failed', sent: 0, devices: counts.devices };
}

export async function handlePageOperator(
  request: PageOperatorRequest,
  deps: PageOperatorDeps
): Promise<PageOperatorResult> {
  const authorization = request.authorization ?? '';
  const { mode, alertId } = readMode(request.body);
  const isServer =
    !!deps.webhookSecret && timingSafeEqual(authorization, `Bearer ${deps.webhookSecret}`);

  if (isServer) {
    if (!alertId) throw new HttpError(400, 'alert_id is required');
    if (mode === undefined || mode === 'page') return await runPage(deps, alertId);
    if (mode === 'reminder') return await runReminder(deps, alertId);
    throw new HttpError(400, 'Unknown mode');
  }

  if (mode !== 'test') throw new HttpError(401, 'Unauthorized');
  const token = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Unauthorized');
  return await runTest(deps, token);
}
