// supabase/functions/send-results/index.ts

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

import { createCallerClient } from '../_shared/http/callerClient.ts';
import { handle } from '../_shared/http/handler.ts';
import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { requireEmailLogWrite } from '../_shared/emailLog.ts';
import { storeEmailContent } from '../_shared/emailLogContent.ts';
import {
  assertSendResultsAuthorization,
  deriveResultsAddresses,
  type SendResultsSupabaseClient,
} from './authz.ts';
import { refuseTestClubSend, type TestClubLogClient } from './testClub.ts';

// Server-side map: organization:sportType → submission email
// Client cannot override this — prevents email redirection abuse.
const SUBMISSION_EMAILS: Record<string, string> = {
  // AKC electronic scent work results submission address, confirmed 2026-07-13.
  'AKC:scent_work': 'eresults@akc.org',
};

const FROM_EMAIL = 'myK9Show <results@myk9show.com>';

// DEPLOY CONTRACT: this handler replaces the caller-supplied `secretaryEmail`
// field with a required `showId` (the security anchor for authorization). This
// is a BREAKING payload change vs the previously-deployed handler, so the new
// edge function must be deployed together with — or before — the new client.
// Supporting the old `secretaryEmail`-only payload is deliberately NOT done: it
// carries no show reference, so it cannot be authorized, and honoring its
// caller-supplied address is the exact SA-020 vector this change closes. The
// app is pre-launch with no real users, so no transitional shim is warranted
// (see memory: pre-launch — skip backwards-compat shims).
interface SendResultsPayload {
  xml: string;
  filename: string;
  organization: string;
  sportType: string;
  // The results' show. Required for the show-official authorization check and
  // to derive cc/reply-to server-side. Any body-supplied cc/reply-to/secretary
  // email is intentionally ignored — the show record is authoritative.
  showId: string;
}

handle<SendResultsPayload>(
  { auth: 'jwt', origins: MYK9SHOW_ORIGINS },
  async ({ req, body, user, supabase }) => {
    const { xml, filename, organization, sportType, showId } = body;

    if (!xml || !filename || !organization || !sportType || !showId) {
      throw new HttpError(
        400,
        'Missing required fields: xml, filename, organization, sportType, showId'
      );
    }

    // Fail-closed: only a show official (secretary/admin) for this show may
    // submit its results. Runs before any config probing or Resend invocation.
    //
    // NOTE (content binding): authorization is on `showId`, but the `xml`
    // payload itself is client-generated and not parsed/validated against the
    // show here. A show official can therefore submit arbitrary results content
    // for their own show — the same authority they already hold via the scoring
    // flow — and the destination is a fixed registry inbox, so blast radius is
    // low. Full content binding (server-side results generation, or validating
    // the XML's show-identifying fields against showId) is tracked as a
    // follow-up and intentionally out of scope for this authz remediation.
    const { show, callerEmail } = await assertSendResultsAuthorization({
      supabase: supabase as unknown as SendResultsSupabaseClient,
      callerClient: createCallerClient(req),
      user,
      showId,
    });

    // A test club's results never go to a registry's real inbox. Before any
    // address lookup or Resend call.
    await refuseTestClubSend(supabase as unknown as TestClubLogClient, show);

    const toEmail = SUBMISSION_EMAILS[`${organization.toUpperCase()}:${sportType.toLowerCase()}`];

    if (!toEmail) {
      const { error: logError } = await supabase.from('email_log').insert({
        recipient_email: null,
        email_type: 'registry_results_submission',
        status: 'failed',
        error_message: 'registry_destination_unconfigured',
        show_id: show.id,
        status_updated_at: new Date().toISOString(),
      });
      requireEmailLogWrite(logError, 'send-results');
      throw new HttpError(400, `No submission email configured for ${organization}:${sportType}`);
    }

    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    if (!resendApiKey) {
      console.error('send-results: RESEND_API_KEY not configured');
      const { error: logError } = await supabase.from('email_log').insert({
        recipient_email: toEmail,
        email_type: 'registry_results_submission',
        status: 'failed',
        error_message: 'email_not_configured',
        show_id: show.id,
        status_updated_at: new Date().toISOString(),
      });
      requireEmailLogWrite(logError, 'send-results');
      throw new HttpError(503, 'Email service not configured');
    }

    // cc + reply-to come from the show's secretary_email, falling back to the
    // authenticated caller's own email — never the request body.
    const { secretaryEmail } = deriveResultsAddresses(show, callerEmail);

    const resultsSubject = `Electronic Results — ${filename}`;
    const resultsHtml = `<p>Electronic results submission from myK9Show attached.</p>`;
    let resendRes: Response;
    try {
      resendRes = await sendResendEmailWithRetry({
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: FROM_EMAIL,
          to: [toEmail],
          ...(secretaryEmail ? { cc: [secretaryEmail], reply_to: secretaryEmail } : {}),
          subject: resultsSubject,
          html: resultsHtml,
          attachments: [
            {
              filename,
              content: btoa(unescape(encodeURIComponent(xml))),
            },
          ],
        }),
      });
    } catch {
      const { error: logError } = await supabase.from('email_log').insert({
        recipient_email: toEmail,
        email_type: 'registry_results_submission',
        status: 'failed',
        error_message: 'email_delivery_error',
        show_id: show.id,
        status_updated_at: new Date().toISOString(),
      });
      requireEmailLogWrite(logError, 'send-results');
      throw new HttpError(502, 'Failed to send email');
    }

    if (!resendRes.ok) {
      await resendRes.text();
      console.error('send-results: Resend error', { status: resendRes.status });
      const { error: logError } = await supabase.from('email_log').insert({
        recipient_email: toEmail,
        email_type: 'registry_results_submission',
        status: 'failed',
        error_message: `provider_http_${resendRes.status}`,
        show_id: show.id,
      });
      requireEmailLogWrite(logError, 'send-results');
      throw new HttpError(502, 'Failed to send email');
    }

    const result = (await resendRes.json()) as { id?: string };
    const { data: logRow, error: logError } = await supabase
      .from('email_log')
      .insert({
        recipient_email: toEmail,
        email_type: 'registry_results_submission',
        resend_message_id: result.id ?? null,
        status: 'sent',
        show_id: show.id,
      })
      .select('id')
      .single();
    requireEmailLogWrite(logError, 'send-results');
    await storeEmailContent(supabase, logRow?.id, resultsSubject, resultsHtml);

    return { success: true };
  }
);
