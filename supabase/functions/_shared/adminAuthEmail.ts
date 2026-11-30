// supabase/functions/_shared/adminAuthEmail.ts
//
// MYK9-2559. The one Resend send used by every admin-triggered auth email
// (admin-invite-user, admin-generate-reset-link): the same headers, the same
// `myk9_email_type` tag, the same message-id read. Delivery is generateLink plus
// Resend rather than GoTrue's mailer for the reason in inviteUserHandler.ts.

import type { ResendEmailRequestInit } from './resendEmail.ts';
import { HttpError } from './http/responses.ts';
import type { AdminSendType } from './adminSendWindow.ts';

export interface AdminSendDeps {
  resendApiKey: string | undefined;
  siteUrl: string;
  fromEmail: string;
  /** Injected so tests never touch the network. Satisfied by sendResendEmailWithRetry. */
  sendEmail: (init: ResendEmailRequestInit) => Promise<Response>;
}

/**
 * Sends one email and returns Resend's message id (null when the response carried none).
 * The tag is what resend-webhook reads to match a delivery event to its email_log row.
 */
export async function sendAdminAuthEmail(
  deps: AdminSendDeps,
  input: {
    to: string;
    subject: string;
    html: string;
    idempotencyKey: string;
    emailType: AdminSendType;
    failureMessage: string;
  }
): Promise<string | null> {
  const response = await deps.sendEmail({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${deps.resendApiKey}`,
      'Idempotency-Key': input.idempotencyKey,
    },
    body: JSON.stringify({
      from: deps.fromEmail,
      to: input.to,
      subject: input.subject,
      html: input.html,
      tags: [{ name: 'myk9_email_type', value: input.emailType }],
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    console.error('resend send failed', response.status, detail);
    throw new HttpError(502, input.failureMessage);
  }

  try {
    const result = (await response.json()) as { id?: unknown };
    return typeof result.id === 'string' && result.id.length > 0 ? result.id : null;
  } catch {
    return null;
  }
}
