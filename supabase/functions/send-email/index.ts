import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

import { createCallerClient } from '../_shared/http/callerClient.ts';
import { handle } from '../_shared/http/handler.ts';
import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { assertSendEmailAuthorization } from './authz.ts';
import { claimSendSlot, type SendLimitClient } from './sendLimit.ts';
import { resolveDerivedRecipient } from './recipientResolution.ts';
import { buildEntryDecisionEmail, type EntryDecisionData } from './entryDecisionEmail.ts';
import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { requireEmailLogWrite } from '../_shared/emailLog.ts';
import { storeEmailContent } from '../_shared/emailLogContent.ts';
import { secretaryReplyTo } from '../_shared/secretaryReplyTo.ts';
import {
  resolveSecretaryEmail,
  type SecretaryLookupClient,
} from '../_shared/resolveSecretaryEmail.ts';

import { resolveSecretaryName, type SecretaryNameClient } from '../_shared/resolveSecretaryName.ts';

// Email sender configuration
const FROM_EMAIL = 'myK9Show <notifications@myk9show.com>';

type EmailData = EntryDecisionData;

handle<EmailData>(
  { auth: 'jwt', origins: MYK9SHOW_ORIGINS },
  async ({ req, body: data, user, supabase }) => {
    // Check for API key
    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    if (!resendApiKey) {
      console.error('RESEND_API_KEY not configured');
      throw new HttpError(503, 'Email service not configured');
    }

    // Validate required fields
    if (!data.to || !data.type) {
      throw new HttpError(400, 'Missing required fields: to, type');
    }

    if (!user) {
      throw new HttpError(401, 'Unauthorized');
    }

    const authzResult = await assertSendEmailAuthorization({
      supabase,
      callerClient: createCallerClient(req),
      user,
      data,
    });

    // Generate email content based on type
    let subject: string;
    let html: string;

    switch (data.type) {
      case 'entry_decision':
        if (!authzResult || authzResult.type !== 'entry_decision') {
          throw new HttpError(500, 'Failed to resolve email recipient');
        }
        // MYK9-2801: the show, its dates and the secretary's name come from the server.
        ({ subject, html } = buildEntryDecisionEmail(data, {
          name: authzResult.registration.show.name,
          startDate: authzResult.registration.show.startDate,
          endDate: authzResult.registration.show.endDate,
          secretaryName: await resolveSecretaryName(
            supabase as unknown as SecretaryNameClient,
            authzResult.registration.show.id,
            user.id
          ),
        }));
        break;

      default:
        throw new HttpError(400, `Unknown email type: ${(data as EmailData).type}`);
    }

    // For message types whose recipient must be derived from the referenced
    // resource (SA-018/SA-019), resolve it from the authz result rather than
    // trusting body `to`/`cc`. A missing/unresolvable resource email fails
    // closed — no send, no fallback to the body-supplied address.
    if (!authzResult || authzResult.type !== data.type) {
      console.error('send-email: missing derived-recipient authz result', data.type);
      throw new HttpError(500, 'Failed to resolve email recipient');
    }
    const resolved = resolveDerivedRecipient(authzResult);
    if (!resolved) {
      if (data.type === 'entry_decision' && authzResult.type === 'entry_decision') {
        const { error: logError } = await supabase.from('email_log').insert({
          recipient_email: null,
          email_type: data.type,
          related_id: data.registrationId ?? null,
          status: 'failed',
          error_message: 'recipient_unresolved',
          show_id: authzResult.registration.show.id,
          status_updated_at: new Date().toISOString(),
        });
        requireEmailLogWrite(logError, 'send-email entry-decision');
      }
      throw new HttpError(
        422,
        'Unable to determine the email recipient for this resource',
        'recipient_unresolved'
      );
    }
    const recipient = resolved.to;
    // cc is server-derived (e.g. secretary cc for entry_decision); body cc
    // stays ignored for these types.
    const cc = resolved.cc?.length ? resolved.cc : undefined;

    const resendPayload = {
      from: FROM_EMAIL,
      to: recipient,
      subject,
      html,
      ...(cc ? { cc } : {}),
      // MYK9-2802: a reply goes to the show's secretary, resolved from the show, not the body.
      ...secretaryReplyTo(
        await resolveSecretaryEmail(
          supabase as unknown as SecretaryLookupClient,
          authzResult.registration.show.id,
          authzResult.registration.show.secretaryEmail
        )
      ),
    };

    await claimSendSlot({ supabase: supabase as unknown as SendLimitClient, userId: user.id });

    // Send email via Resend
    let response: Response;
    try {
      response = await sendResendEmailWithRetry({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resendApiKey}`,
        },
        body: JSON.stringify(resendPayload),
      });
    } catch {
      if (data.type === 'entry_decision' && authzResult?.type === 'entry_decision') {
        const { error: logError } = await supabase.from('email_log').insert({
          recipient_email: recipient,
          email_type: data.type,
          related_id: data.registrationId ?? null,
          status: 'failed',
          error_message: 'email_delivery_error',
          show_id: authzResult.registration.show.id,
          status_updated_at: new Date().toISOString(),
        });
        requireEmailLogWrite(logError, 'send-email entry-decision');
      }
      throw new HttpError(502, 'Failed to send email');
    }

    if (!response.ok) {
      await response.text();
      if (data.type === 'entry_decision' && authzResult?.type === 'entry_decision') {
        const { error: logError } = await supabase.from('email_log').insert({
          recipient_email: recipient,
          email_type: data.type,
          related_id: data.registrationId ?? null,
          status: 'failed',
          error_message: `provider_http_${response.status}`,
          show_id: authzResult.registration.show.id,
        });
        requireEmailLogWrite(logError, 'send-email entry-decision');
      }
      throw new HttpError(500, 'Failed to send email');
    }

    const result = await response.json();
    console.log(`Email sent successfully: ${result.id}`);

    // Log the email in the database for tracking
    const logRow: Record<string, unknown> = {
      recipient_email: recipient,
      email_type: data.type,
      resend_message_id: result.id,
      status: 'sent',
    };
    if ('registrationId' in data && data.registrationId) {
      logRow.related_id = data.registrationId;
    }
    if (data.type === 'entry_decision' && authzResult?.type === 'entry_decision') {
      logRow.show_id = authzResult.registration.show.id;
    }
    const { data: loggedRow, error: logError } = await supabase
      .from('email_log')
      .insert(logRow)
      .select('id')
      .single();
    if (data.type === 'entry_decision') {
      requireEmailLogWrite(logError, 'send-email entry-decision');
      // MYK9-2115: keep a copy for the show's delivery history. Show-scoped only; a support
      // notification (no show_id) is never stored.
      if (logRow.show_id) await storeEmailContent(supabase, loggedRow?.id, subject, html);
    } else if (logError) {
      console.error('send-email: failed to record platform email log', { code: logError.code });
    }

    return { success: true, id: result.id };
  }
);
