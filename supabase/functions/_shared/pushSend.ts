// supabase/functions/_shared/pushSend.ts
//
// The one choke point for server-side web-push sends (MYK9-2602). A send is a request
// from the Edge runtime to the stored endpoint URL, and claim_my_push_subscription
// accepts any string, so every sender goes through sendGuardedNotification: an endpoint
// outside the push-service allowlist gets no request and rejects with
// PushEndpointRefusedError. The rejection carries no statusCode, so callers count it as
// an ordinary failure and never delete the row (the host may just be one we have not
// listed yet). Logs carry the host only: the URL is a capability.

import { isAllowedPushEndpoint } from './pushEndpointAllowlist.ts';

/** The slice of the `web-push` module the senders use. */
export interface GuardedWebPush {
  sendNotification(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options?: Record<string, unknown>
  ): Promise<unknown>;
}

export class PushEndpointRefusedError extends Error {
  readonly host: string;
  constructor(host: string) {
    super(`push endpoint host not allowed: ${host}`);
    this.name = 'PushEndpointRefusedError';
    this.host = host;
  }
}

/** Host of a stored endpoint for logs, never the path or query. */
export function endpointHostForLog(endpoint: string): string {
  try {
    return new URL(endpoint).hostname || 'unparseable';
  } catch {
    return 'unparseable';
  }
}

export function isPushEndpointRefused(err: unknown): err is PushEndpointRefusedError {
  return err instanceof PushEndpointRefusedError;
}

export async function sendGuardedNotification(
  webpush: GuardedWebPush,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  options?: Record<string, unknown>
): Promise<unknown> {
  // Send the canonical href that passed the check, never the stored string: web-push
  // derives the request host with legacy url.parse, which can read an odd authority
  // differently from WHATWG URL.
  let canonical: string;
  try {
    canonical = new URL(subscription.endpoint).href;
  } catch {
    throw new PushEndpointRefusedError('unparseable');
  }
  if (!isAllowedPushEndpoint(canonical)) {
    throw new PushEndpointRefusedError(endpointHostForLog(canonical));
  }
  return webpush.sendNotification({ ...subscription, endpoint: canonical }, payload, options);
}
