// Per-device outcomes and the row's page_state (MYK9-2402, "Mixed results are retried
// per device"). Pure, so the retry rules are tested without a push service.
//
// page_detail.endpoints records each subscription endpoint's latest outcome, keyed by a
// hash of the endpoint (the URL is a capability; it never lands in a row an admin reads).
// A retry sends only to endpoints that failed with a retryable error, or that the person
// added since: never to one that already accepted, never to one the push service refused
// for good. A `paged` row with a retryable endpoint left is still retried, for that
// endpoint only (one device took the page; the other is still owed it). The row is
// `paged` once any device accepted, `no_device` when the recipients
// have no live subscription, and `failed` while every attempt failed.

export type EndpointStatus = 'accepted' | 'retryable' | 'rejected' | 'gone';

export interface EndpointOutcome {
  user: string;
  status: EndpointStatus;
  /** The push service's HTTP status, or null for a network error or timeout. */
  code: number | null;
  at: string;
}

export type EndpointOutcomes = Record<string, EndpointOutcome>;

export type PageState = 'pending' | 'paged' | 'no_device' | 'failed';

export interface PageCounts {
  recipients: number;
  devices: number;
  accepted: number;
  /** Every live endpoint that did not accept: retryable and rejected. */
  failed: number;
  /** The part of `failed` a later attempt will send to again. */
  retryable: number;
  gone: number;
}

export interface ReminderDetail extends PageCounts {
  at: string;
}

export interface PageDetail extends PageCounts {
  endpoints: EndpointOutcomes;
  last_attempt_at: string;
  /** Set when the last attempt broke before it could send (a lookup outage). */
  last_error?: string;
  reminder?: ReminderDetail;
}

/** web-push rejects with `statusCode` for an HTTP answer; anything else is the network. */
export function classifyPushError(err: unknown): { status: EndpointStatus; code: number | null } {
  const raw = (err as { statusCode?: unknown } | null)?.statusCode;
  const code = typeof raw === 'number' ? raw : null;
  if (code === 404 || code === 410) return { status: 'gone', code };
  if (code === null || code === 429 || code >= 500) return { status: 'retryable', code };
  return { status: 'rejected', code };
}

/** Read a stored page_detail defensively: a malformed value counts as no history. */
export function readEndpointOutcomes(detail: unknown): EndpointOutcomes {
  const endpoints = (detail as { endpoints?: unknown } | null)?.endpoints;
  if (!endpoints || typeof endpoints !== 'object' || Array.isArray(endpoints)) return {};
  const out: EndpointOutcomes = {};
  for (const [key, value] of Object.entries(endpoints as Record<string, unknown>)) {
    const status = (value as { status?: unknown } | null)?.status;
    if (
      status === 'accepted' ||
      status === 'retryable' ||
      status === 'rejected' ||
      status === 'gone'
    ) {
      out[key] = value as EndpointOutcome;
    }
  }
  return out;
}

/** True when this endpoint should be sent to on this attempt. */
export function shouldSendTo(previous: EndpointOutcome | undefined): boolean {
  return previous === undefined || previous.status === 'retryable';
}

/** Devices counts every live endpoint (accepted or still failing); gone ones are apart. */
export function countOutcomes(endpoints: EndpointOutcomes, recipients: number): PageCounts {
  let accepted = 0;
  let failed = 0;
  let retryable = 0;
  let gone = 0;
  for (const outcome of Object.values(endpoints)) {
    if (outcome.status === 'accepted') accepted += 1;
    else if (outcome.status === 'gone') gone += 1;
    else {
      failed += 1;
      if (outcome.status === 'retryable') retryable += 1;
    }
  }
  return { recipients, devices: accepted + failed, accepted, failed, retryable, gone };
}

/** True when some endpoint is still owed a retry. */
export function hasRetryableEndpoint(endpoints: EndpointOutcomes): boolean {
  return Object.values(endpoints).some(outcome => outcome.status === 'retryable');
}

/** The row's state after an attempt, from every endpoint's latest outcome. */
export function decidePageState(endpoints: EndpointOutcomes): PageState {
  const outcomes = Object.values(endpoints);
  if (outcomes.some(outcome => outcome.status === 'accepted')) return 'paged';
  if (outcomes.every(outcome => outcome.status === 'gone')) return 'no_device';
  return 'failed';
}
