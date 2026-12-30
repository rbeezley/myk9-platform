// page-operator (MYK9-2402): pages every site admin's devices for an urgent
// operator_alerts row, and sends a site admin's own test alert.
//
// Callers:
//   - trg_notify_operator_page (AFTER INSERT of an open urgent row), by net.http_post with
//     the push webhook secret, body { alert_id, mode: 'page' };
//   - cron-health-check, same secret, for each row operator_pages_due() lists (a retry,
//     the one reminder, or the fallback email), body { alert_id, mode: 'page' | 'reminder' | 'email' };
//   - the /admin/health "Send a test alert to my phone" button, with the caller's session,
//     body { mode: 'test' }.
// Deployed with --no-verify-jwt: the handler authenticates each caller itself.
// Request logic: pageOperator.ts. Plan: docs/plan-operator-phone-alerts.md.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import webpush from 'npm:web-push@3.6.7';

import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { handle } from '../_shared/http/handler.ts';
import { sendGuardedNotification } from '../_shared/pushSend.ts';
import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { handlePageOperator } from './pageOperator.ts';
import { createDatabaseDeps, hashEndpoint } from './supabaseDeps.ts';

const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')!;
const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')!;
const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@myk9show.com';

webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

handle<unknown>({ auth: 'none', origins: MYK9SHOW_ORIGINS }, async ({ req, body, supabase }) =>
  handlePageOperator(
    { authorization: req.headers.get('Authorization'), body },
    {
      ...createDatabaseDeps(supabase),
      webhookSecret: Deno.env.get('PUSH_WEBHOOK_SECRET'),
      send: async (sub, payload, { ttlSeconds, timeoutMs }) => {
        await sendGuardedNotification(
          webpush,
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
          { timeout: timeoutMs, TTL: ttlSeconds }
        );
      },
      hashEndpoint,
      siteUrl: Deno.env.get('SITE_URL') ?? 'https://myk9show.com',
      sendEmail: async email => {
        const apiKey = Deno.env.get('RESEND_API_KEY');
        if (!apiKey) return false;
        const response = await sendResendEmailWithRetry({
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'Idempotency-Key': email.idempotencyKey,
          },
          body: JSON.stringify({
            from: 'myK9Show <notifications@myk9show.com>',
            // The same inbox alertAdmin writes to.
            to: Deno.env.get('PLATFORM_ALERT_EMAIL') ?? 'richardbeezley1@gmail.com',
            subject: email.subject,
            html: email.html,
          }),
        });
        if (!response.ok) throw new Error(`Alert fallback email failed (${response.status})`);
        return true;
      },
      now: () => new Date(),
      log: console.log,
    }
  )
);
