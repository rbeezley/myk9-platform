import { brandedEmail, brandedEmailCallout } from '../_shared/brandedEmail.ts';
import { RESEND_BATCH_EMAILS_URL, sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { secretaryReplyTo } from '../_shared/secretaryReplyTo.ts';
import { storeEmailContents, type EmailContentClient } from '../_shared/emailLogContent.ts';
import type { EmailAudience, EmailRecipient } from './targeting.ts';

const FROM_EMAIL = 'myK9Show <notifications@myk9show.com>';
// Resend's batch endpoint takes up to 100 emails per call; batches go one at a time
// so a large show stays under the provider's request-rate limit.
const EMAIL_BATCH_SIZE = 100;

export const SHOW_MESSAGE_EMAIL_TYPE = 'show_message';

export interface SendShowMessageEmailsArgs {
  showId: string;
  showName: string;
  /** The show's secretary_email: a reply to the message goes there (MYK9-2802). */
  secretaryEmail: string | null;
  body: string;
  messageId: string | null;
  recipients: EmailRecipient[];
}

export interface EmailLogRow {
  recipient_email: string;
  email_type: string;
  related_id: string | null;
  resend_message_id: string | null;
  status: 'sent' | 'failed';
  error_message: string | null;
  show_id: string;
}

export interface SendShowMessageEmailsResult {
  sent: number;
  failed: number;
  // One row per attempt, for the caller to write to email_log.
  logRows: EmailLogRow[];
}

export type SendShowMessageEmails = (
  args: SendShowMessageEmailsArgs
) => Promise<SendShowMessageEmailsResult>;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function buildShowMessageEmailSubject(showName: string): string {
  return `Message from the show secretary - ${showName}`;
}

export function buildShowMessageEmailHtml(args: {
  showName: string;
  body: string;
  name: string;
}): string {
  return brandedEmail({
    title: escapeHtml(args.showName),
    body: `<p style="margin: 0 0 8px;">Hi ${escapeHtml(args.name)},</p>
        <p style="margin: 0 0 16px;">A message from the show secretary for <strong>${escapeHtml(args.showName)}</strong>:</p>
        ${brandedEmailCallout(`<p style="margin: 0; font-size: 15px; line-height: 24px; white-space: pre-line;">${escapeHtml(args.body)}</p>`)}`,
    footerNote: 'You are receiving this because you have an entry in this show.',
  });
}

// Sends one email per recipient through Resend's batch endpoint and reports what happened. Never
// throws for a single bad address: a failure is a counted, logged result.
export function createShowMessageEmailSender(deps: {
  apiKey: string | undefined;
  fetchImpl?: typeof fetch;
}): SendShowMessageEmails {
  return async args => {
    const logRows: EmailLogRow[] = [];
    let sent = 0;
    let failed = 0;
    const row = (
      recipient: EmailRecipient,
      status: 'sent' | 'failed',
      resendId: string | null,
      error: string | null
    ): EmailLogRow => ({
      recipient_email: recipient.email,
      email_type: SHOW_MESSAGE_EMAIL_TYPE,
      related_id: args.messageId,
      resend_message_id: resendId,
      status,
      error_message: error,
      show_id: args.showId,
    });

    for (let i = 0; i < args.recipients.length; i += EMAIL_BATCH_SIZE) {
      const batch = args.recipients.slice(i, i + EMAIL_BATCH_SIZE);
      const failBatch = (error: string) => {
        for (const recipient of batch) logRows.push(row(recipient, 'failed', null, error));
        failed += batch.length;
      };
      if (!deps.apiKey) {
        failBatch('email_not_configured');
        continue;
      }
      const post = (payload: unknown, url?: string) =>
        sendResendEmailWithRetry(
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${deps.apiKey}`,
            },
            body: JSON.stringify(payload),
          },
          { ...(url ? { url } : {}), ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) }
        );
      const emailFor = (recipient: EmailRecipient) => ({
        from: FROM_EMAIL,
        to: recipient.email,
        subject: buildShowMessageEmailSubject(args.showName),
        html: buildShowMessageEmailHtml({
          showName: args.showName,
          body: args.body,
          name: recipient.name,
        }),
        ...secretaryReplyTo(args.secretaryEmail),
      });
      try {
        const response = await post(batch.map(emailFor), RESEND_BATCH_EMAILS_URL);
        if (!response.ok) {
          await response.text();
          if (response.status >= 400 && response.status < 500 && response.status !== 429) {
            // Resend rejects a whole batch for one bad address. Retry the people one at a
            // time so a single bad address cannot sink the rest.
            for (const recipient of batch) {
              try {
                const single = await post(emailFor(recipient));
                if (!single.ok) {
                  await single.text();
                  failed++;
                  logRows.push(row(recipient, 'failed', null, `provider_http_${single.status}`));
                  continue;
                }
                const one = (await single.json()) as { id?: string };
                sent++;
                logRows.push(row(recipient, 'sent', one.id ?? null, null));
              } catch {
                failed++;
                logRows.push(row(recipient, 'failed', null, 'email_delivery_error'));
              }
            }
            continue;
          }
          failBatch(`provider_http_${response.status}`);
          continue;
        }
        const result = (await response.json()) as { data?: { id?: string }[] };
        const ids = result.data ?? [];
        if (ids.length !== batch.length) {
          // Cannot map ids back to people, so none of them can be claimed as sent.
          failBatch('provider_response_mismatch');
          continue;
        }
        batch.forEach((recipient, index) => {
          sent++;
          logRows.push(row(recipient, 'sent', ids[index]?.id ?? null, null));
        });
      } catch {
        failBatch('email_delivery_error');
      }
    }

    return { sent, failed, logRows };
  };
}

interface LoggedRow {
  id: string;
  recipient_email: string | null;
}

/** The rows the insert returned, or null when they are not the shape we asked for. */
function loggedRows(value: unknown): LoggedRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: LoggedRow[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) return null;
    const { id, recipient_email: email } = item as Record<string, unknown>;
    if (typeof id !== 'string') return null;
    if (email !== null && typeof email !== 'string') return null;
    rows.push({ id, recipient_email: email });
  }
  return rows;
}

// Delivery history is best-effort after the mail has gone out: failing the request
// here would invite a retry that emails everyone twice.
// MYK9-2115: `copyFor` rebuilds what one recipient was sent, so the secretary can read it.
export async function writeEmailLog(
  supabase: {
    from(table: string): {
      insert(rows: unknown): {
        select(columns: string): PromiseLike<{ data: unknown; error: unknown }>;
      };
    };
  },
  rows: EmailLogRow[],
  copyFor?: (recipientEmail: string) => { subject: string; html: string }
): Promise<boolean> {
  if (rows.length === 0) return true;
  const { data: returned, error } = await supabase
    .from('email_log')
    .insert(rows)
    .select('id, recipient_email');
  if (error) {
    console.error('send-targeted-message: failed to record email delivery history');
    return false;
  }
  const data = loggedRows(returned);
  if (copyFor && data) {
    // Pair each copy to its email_log row by recipient, never by position. A recipient that
    // appears twice, or has no returned row, is skipped (and logged) rather than risk a mismatch.
    const idsByEmail = new Map<string, string[]>();
    for (const logged of data) {
      if (!logged.recipient_email) continue;
      idsByEmail.set(logged.recipient_email, [
        ...(idsByEmail.get(logged.recipient_email) ?? []),
        logged.id,
      ]);
    }
    const sentCount = new Map<string, number>();
    for (const row of rows) {
      sentCount.set(row.recipient_email, (sentCount.get(row.recipient_email) ?? 0) + 1);
    }
    const items: Array<{ emailLogId: string; subject: string; html: string }> = [];
    for (const [email, count] of sentCount) {
      const ids = idsByEmail.get(email);
      if (count !== 1 || !ids || ids.length !== 1) {
        console.error('send-targeted-message: skipped keeping a copy of an email', {
          reason: count !== 1 ? 'duplicate_recipient' : 'no_matching_log_row',
        });
        continue;
      }
      items.push({ emailLogId: ids[0]!, ...copyFor(email) });
    }
    await storeEmailContents(supabase as unknown as EmailContentClient, items);
  }
  return true;
}

export function emailFields(
  audience: EmailAudience | null,
  sent = 0,
  failed = 0,
  logFailed = false
) {
  if (!audience) return {};
  return {
    email_recipients: audience.recipients.length,
    email_sent: sent,
    email_failed: failed,
    email_missing: audience.missing,
    ...(logFailed ? { email_log_failed: true } : {}),
  };
}
