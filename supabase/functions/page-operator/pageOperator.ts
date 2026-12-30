// page-operator's request logic (MYK9-2402). Deno-free: index.ts wires the Supabase
// client and web-push into PageOperatorDeps, and the tests pass fakes.
//
// Three modes:
//   page      the insert trigger, or cron-health-check retrying a row that is still due.
//   reminder  cron-health-check, once, 30 minutes after paged_at.
//   email     cron-health-check, when no phone received the alert and nobody has been
//             emailed about it (MYK9-3816).
//   test      a site admin's "Send a test alert to my phone": the caller's devices only.
// page and reminder authenticate with the push webhook secret (the trigger reads it from
// Vault as push_webhook_secret); test authenticates with the caller's own session.
//
// page and reminder run under a delivery lease. claimPage (claim_operator_page) returns the
// row only while it is due and no other worker holds a live lease; the due rule lives in
// SQL, so a row that is resolved, settled, out of attempts or already reminded is never
// claimed. Every result goes back through finishPage (finish_operator_page) with the
// lease token, which also clears the lease. A worker that lost its lease writes nothing.
// Delivery is at least once: a send the worker stopped waiting on (sendPool.ts) may still
// arrive, and the device is sent to again on the next attempt.

import { HttpError } from '../_shared/http/responses.ts';
import { timingSafeEqual } from '../_shared/timingSafeEqual.ts';
import { buildFallbackEmail, type AlertFallbackEmail } from './fallbackEmail.ts';
import { buildPagePayload } from './pageMessage.ts';
import {
  countOutcomes,
  decidePageState,
  readEndpointOutcomes,
  shouldSendTo,
  type EndpointOutcomes,
  type PageCounts,
  type PageDetail,
  type PageState,
} from './pageOutcomes.ts';
import { isAllowedPushEndpoint } from '../_shared/pushEndpointAllowlist.ts';
import {
  SEND_BUDGET_MS,
  sendAll,
  type KeyedSubscription,
  type SendPoolDeps,
  type Subscription,
} from './sendPool.ts';

export type { Subscription } from './sendPool.ts';

export type PageMode = 'page' | 'reminder' | 'email';

/** A row page-operator holds the lease on, as claim_operator_page returns it. */
export interface ClaimedAlert {
  lease_token: string;
  id: string;
  page_kind: string | null;
  page_show_id: string | null;
  page_state: PageState;
  /** Already counts this attempt in page mode. */
  page_attempts: number;
  page_detail: unknown;
  paged_at: string | null;
  reminded_at: string | null;
}

/** The leased result write. An omitted field is left as it is. */
export interface PageResultWrite {
  page_state?: PageState;
  paged_at?: string;
  reminded_at?: string;
  page_detail?: PageDetail;
  emailed_at?: string;
}

export interface PageOperatorDeps extends SendPoolDeps {
  webhookSecret: string | undefined;
  /** The auth user id behind a session token, or null when it is not a valid session. */
  verifyUser: (token: string) => Promise<string | null>;
  claimPage: (alertId: string, mode: PageMode) => Promise<ClaimedAlert | null>;
  /** False when the lease was lost and nothing was written. */
  finishPage: (alertId: string, leaseToken: string, write: PageResultWrite) => Promise<boolean>;
  /** Every site admin with an account (public.operator_page_recipients). */
  listRecipients: () => Promise<string[]>;
  listSubscriptions: (userIds: string[]) => Promise<Subscription[]>;
  /** The name of a show that still exists, or null. */
  showName: (showId: string) => Promise<string | null>;
  insertTest: (userId: string) => Promise<string>;
  saveTest: (id: string, counts: { accepted: number; failed: number }) => Promise<void>;
  hashEndpoint: (endpoint: string) => Promise<string>;
  /** The fallback email to the platform alert inbox (MYK9-3816). False: nothing was sent.
   * May throw when the provider refuses it. */
  sendEmail: (email: AlertFallbackEmail) => Promise<boolean>;
  siteUrl: string;
  log?: (message: string) => void;
}

export interface PageOperatorRequest {
  authorization: string | null;
  body: unknown;
}

export type PageOperatorResult =
  | { mode: PageMode; skipped: 'not_due' }
  | { mode: 'page'; state: PageState; attempts: number; counts: PageCounts; written: boolean }
  /** reminded: reminded_at was stamped (a device accepted, and the lease still held). */
  | { mode: 'reminder'; counts: PageCounts; reminded: boolean }
  | { mode: 'email'; emailed: boolean }
  | { mode: 'test'; outcome: 'sent' | 'no_device' | 'failed'; sent: number; devices: number };

interface Audience {
  recipients: string[];
  keyed: KeyedSubscription[];
  /** Subscriptions found for the recipients, before the endpoint allowlist. */
  found: number;
  showName: string | null;
}

/** Recipients, their allowlisted subscriptions keyed by hash, and the show name. */
async function resolveAudience(
  deps: PageOperatorDeps,
  alert: ClaimedAlert | null,
  userIds?: string[]
): Promise<Audience> {
  const recipients = userIds ?? (await deps.listRecipients());
  const subscriptions = recipients.length ? await deps.listSubscriptions(recipients) : [];
  const allowed = subscriptions.filter(sub => isAllowedPushEndpoint(sub.endpoint));
  if (allowed.length < subscriptions.length) {
    deps.log?.(
      `page-operator: skipped ${subscriptions.length - allowed.length} endpoint(s) outside the push services`
    );
  }
  const keyed = await Promise.all(
    allowed.map(async sub => ({ sub, key: await deps.hashEndpoint(sub.endpoint) }))
  );
  const showName = alert?.page_show_id ? await deps.showName(alert.page_show_id) : null;
  return { recipients, keyed, found: subscriptions.length, showName };
}

function readMode(body: unknown): { mode: string | undefined; alertId: string | undefined } {
  const record = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  return {
    mode: typeof record.mode === 'string' ? record.mode : undefined,
    alertId: typeof record.alert_id === 'string' ? record.alert_id : undefined,
  };
}

function readReminder(detail: unknown): { reminder: PageDetail['reminder'] } | null {
  const reminder = (detail as { reminder?: unknown } | null)?.reminder;
  return reminder && typeof reminder === 'object'
    ? { reminder: reminder as PageDetail['reminder'] }
    : null;
}

function count(detail: unknown, key: string): number {
  const value = (detail as Record<string, unknown> | null)?.[key];
  return typeof value === 'number' && value >= 0 ? value : 0;
}

async function finish(
  deps: PageOperatorDeps,
  alert: ClaimedAlert,
  write: PageResultWrite
): Promise<boolean> {
  const written = await deps.finishPage(alert.id, alert.lease_token, write);
  if (!written) deps.log?.(`page-operator: alert ${alert.id} lease lost; result not written`);
  return written;
}

/** In a failure path: a broken write must not hide the original error; the lease lapses. */
async function finishQuietly(
  deps: PageOperatorDeps,
  alert: ClaimedAlert,
  write: PageResultWrite
): Promise<void> {
  try {
    await finish(deps, alert, write);
  } catch (writeErr) {
    console.error(`page-operator: could not record the broken attempt on ${alert.id}`, writeErr);
  }
}

async function runPage(deps: PageOperatorDeps, alertId: string): Promise<PageOperatorResult> {
  const alert = await deps.claimPage(alertId, 'page');
  if (!alert) return { mode: 'page', skipped: 'not_due' };
  const started = deps.now();
  const at = started.toISOString();
  const previous = readEndpointOutcomes(alert.page_detail);
  const wasPaged = alert.page_state === 'paged';

  let audience: Audience;
  try {
    audience = await resolveAudience(deps, alert);
  } catch (err) {
    // The attempt is counted; record that it broke and release the lease, so the board
    // and the next sweep see a failed attempt rather than a row that looks like it is
    // still sending.
    await finishQuietly(deps, alert, {
      page_state: wasPaged ? 'paged' : 'failed',
      page_detail: {
        ...countOutcomes(previous, count(alert.page_detail, 'recipients')),
        endpoints: previous,
        last_attempt_at: at,
        last_error: err instanceof Error ? err.message : String(err),
        ...(readReminder(alert.page_detail) ?? {}),
      },
    });
    throw err;
  }

  // A paged row retries only the devices that failed with a retryable error: the page
  // already reached someone, so a device added since is not paged late.
  const toSend = audience.keyed.filter(({ key }) =>
    wasPaged ? previous[key]?.status === 'retryable' : shouldSendTo(previous[key])
  );
  const payload = buildPagePayload({
    mode: 'page',
    id: alert.id,
    kind: alert.page_kind,
    showName: audience.showName,
  });
  const sent = await sendAll(deps, toSend, payload, {
    at,
    deadline: started.getTime() + SEND_BUDGET_MS,
  });

  // Every live subscription's latest outcome; an acceptance stays recorded even after
  // its subscription is gone, because the device did take the page.
  const endpoints: EndpointOutcomes = {};
  for (const [key, outcome] of Object.entries(previous)) {
    if (outcome.status === 'accepted') endpoints[key] = outcome;
  }
  for (const { key } of audience.keyed) {
    const outcome = sent.endpoints[key] ?? previous[key];
    if (outcome) endpoints[key] = outcome;
  }
  const state = decidePageState(endpoints);
  const counts = countOutcomes(endpoints, audience.recipients.length);
  const written = await finish(deps, alert, {
    page_state: state,
    ...(state === 'paged' ? { paged_at: at } : {}),
    page_detail: {
      ...counts,
      endpoints,
      last_attempt_at: at,
      ...(readReminder(alert.page_detail) ?? {}),
    },
  });
  deps.log?.(
    `page-operator: alert ${alert.id} attempt ${alert.page_attempts} -> ${state} (accepted ${counts.accepted}, failed ${counts.failed}, gone ${counts.gone}, not reached ${sent.notStarted})`
  );
  return { mode: 'page', state, attempts: alert.page_attempts, counts, written };
}

async function runReminder(deps: PageOperatorDeps, alertId: string): Promise<PageOperatorResult> {
  const alert = await deps.claimPage(alertId, 'reminder');
  if (!alert) return { mode: 'reminder', skipped: 'not_due' };
  const started = deps.now();
  const at = started.toISOString();

  const stored = (alert.page_detail ?? {}) as PageDetail;
  // The claim already counted this attempt on the row; this is the same number for the board.
  const attempts = count(stored.reminder, 'attempts') + 1;
  const record = (counts: PageCounts): PageDetail => ({
    ...stored,
    reminder: { ...counts, at, attempts },
  });

  let audience: Audience;
  try {
    audience = await resolveAudience(deps, alert);
  } catch (err) {
    // Nothing was sent: record the failed attempt and release the lease, reminded_at
    // unset. The claim stamped last_reminder_attempt_at, so the next sweep after 10
    // minutes retries, up to the cap.
    await finishQuietly(deps, alert, { page_detail: record(countOutcomes({}, 0)) });
    throw err;
  }

  const payload = buildPagePayload({
    mode: 'reminder',
    id: alert.id,
    kind: alert.page_kind,
    showName: audience.showName,
  });
  const sent = await sendAll(deps, audience.keyed, payload, {
    at,
    deadline: started.getTime() + SEND_BUDGET_MS,
  });
  const counts = countOutcomes(sent.endpoints, audience.recipients.length);
  if (counts.accepted === 0) {
    // Nothing reached a device (no device, all failed, or none reached in time). Record
    // the failed attempt for the board, without reminded_at; the claim's
    // last_reminder_attempt_at spaces the retry 10 minutes out and reminder_attempts caps
    // it. One acceptance is enough; a reminder is a nudge, so per-device progress is not
    // kept.
    await finish(deps, alert, { page_detail: record(counts) });
    deps.log?.(`page-operator: alert ${alert.id} reminder reached no device (try ${attempts})`);
    return { mode: 'reminder', counts, reminded: false };
  }
  // reminded_at is set here, in the leased result write, once a device accepted.
  const written = await finish(deps, alert, {
    reminded_at: at,
    page_detail: record(counts),
  });
  deps.log?.(`page-operator: alert ${alert.id} reminder (accepted ${counts.accepted})`);
  return { mode: 'reminder', counts, reminded: written };
}

/** MYK9-3816: no phone received this urgent alert, so email it. Carries only what a push
 * may carry. A send that fails releases the lease; the due rule retries it. */
async function runEmail(deps: PageOperatorDeps, alertId: string): Promise<PageOperatorResult> {
  const alert = await deps.claimPage(alertId, 'email');
  if (!alert) return { mode: 'email', skipped: 'not_due' };
  let emailed = false;
  try {
    const showName = alert.page_show_id ? await deps.showName(alert.page_show_id) : null;
    emailed = await deps.sendEmail(
      buildFallbackEmail({
        id: alert.id,
        kind: alert.page_kind,
        showName,
        siteUrl: deps.siteUrl,
      })
    );
  } catch (err) {
    await finishQuietly(deps, alert, {});
    throw err;
  }
  await finish(deps, alert, emailed ? { emailed_at: deps.now().toISOString() } : {});
  deps.log?.(`page-operator: alert ${alert.id} fallback email ${emailed ? 'sent' : 'not sent'}`);
  return { mode: 'email', emailed };
}

async function runTest(deps: PageOperatorDeps, token: string): Promise<PageOperatorResult> {
  const userId = await deps.verifyUser(token);
  if (!userId) throw new HttpError(401, 'Unauthorized');
  const recipients = await deps.listRecipients();
  if (!recipients.includes(userId)) throw new HttpError(403, 'Only a site admin can send this');

  const { keyed, found } = await resolveAudience(deps, null, [userId]);
  if (keyed.length === 0) {
    // Tells "no subscription row for this account" (0, 0) from "rows the allowlist dropped".
    deps.log?.(`page-operator: test found no device (subscriptions=${found}, allowed=0)`);
    return { mode: 'test', outcome: 'no_device', sent: 0, devices: 0 };
  }
  const testId = await deps.insertTest(userId);
  const started = deps.now();
  const payload = buildPagePayload({ mode: 'test', id: testId, kind: 'test' });
  const sent = await sendAll(deps, keyed, payload, {
    at: started.toISOString(),
    deadline: started.getTime() + SEND_BUDGET_MS,
  });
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
    if (mode === 'email') return await runEmail(deps, alertId);
    throw new HttpError(400, 'Unknown mode');
  }

  if (mode !== 'test') throw new HttpError(401, 'Unauthorized');
  const token = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new HttpError(401, 'Unauthorized');
  return await runTest(deps, token);
}
