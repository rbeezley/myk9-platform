import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import webpush from 'npm:web-push@3.6.7';

import { handle } from '../_shared/http/handler.ts';
import { endpointHostForLog, sendGuardedNotification } from '../_shared/pushSend.ts';
import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { timingSafeEqual } from '../_shared/timingSafeEqual.ts';

const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')!;
const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')!;
const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@myk9show.com';

webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

interface SendPushPayload {
  user_id?: string;
  payload?: unknown;
}

// Dual-mode auth: accepts either service-role key (server-to-server, used by
// push-trigger-* webhooks via supabase.functions.invoke) or user JWT (client
// pushing to themselves). The envelope's built-in JWT validation can't
// express this contract, so we use auth: 'none' and validate in-handler.
handle<SendPushPayload>(
  { auth: 'none', origins: MYK9SHOW_ORIGINS },
  async ({ req, body, supabase }) => {
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.replace('Bearer ', '');

    if (!token) {
      throw new HttpError(401, 'Unauthorized');
    }

    const { user_id, payload } = body;

    if (!user_id || !payload) {
      throw new HttpError(400, 'user_id and payload are required');
    }

    // If not service role key, verify as JWT and enforce self-send only.
    //
    // MYK9-471 / SA-2026-09-12-03: this was `token !== supabaseServiceKey`, the last
    // non-constant-time secret comparison in the repo after MYK9-404 fixed
    // send-confirmation-email. Every other gate — requireFunctionSecret,
    // requirePushWebhookSecret, assertWaitlistInviteSecret, requireConfirmationEmailSecret —
    // uses the shared constant-time compare, and the value on the right here is the SERVICE
    // ROLE KEY rather than a single-purpose function secret. Not practically exploitable over a
    // network against a high-entropy key; the point is that the next gate someone copies from
    // should be the right shape.
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    if (!timingSafeEqual(token, supabaseServiceKey)) {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser(token);
      if (authError || !user) {
        throw new HttpError(401, 'Invalid token');
      }
      if (user.id !== user_id) {
        throw new HttpError(403, 'Cannot send push to other users');
      }
    }

    const { data: subscriptions, error } = await supabase
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .eq('user_id', user_id);

    if (error) throw error;
    if (!subscriptions?.length) {
      return { sent: 0, message: 'No subscriptions found' };
    }

    let sent = 0;
    const errors: string[] = [];
    const expiredEndpoints: string[] = [];

    for (const sub of subscriptions) {
      try {
        await sendGuardedNotification(
          webpush,
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify(payload)
        );
        sent++;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 410 || statusCode === 404) {
          expiredEndpoints.push(sub.endpoint);
        }
        errors.push(`${endpointHostForLog(sub.endpoint)}: ${(err as Error).message}`);
      }
    }

    // Batch-delete expired subscriptions in a single query
    if (expiredEndpoints.length > 0) {
      await supabase
        .from('push_subscriptions')
        .delete()
        .eq('user_id', user_id)
        .in('endpoint', expiredEndpoints);
    }

    // `expired` counts the errors that were 404/410 (permanent: those
    // subscriptions are deleted above). push-trigger-scoring reads it to tell
    // "nothing more can be delivered" from a failure worth retrying (MYK9-737).
    return {
      sent,
      errors: errors.length ? errors : undefined,
      expired: expiredEndpoints.length,
    };
  }
);
