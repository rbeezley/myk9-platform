// supabase/functions/_shared/adminSendWindow.ts
//
// MYK9-2559. The "already sent" rule shared by admin-invite-user and
// admin-generate-reset-link. Each admin-triggered auth email is recorded in
// email_log (related_id = people.id); before sending, the newest row for the same
// person and type is read, and a send younger than the window is not repeated.
// A second click, a retry from a toast or two admins acting at once therefore
// cannot mail the same person twice, and generateLink is never called a second
// time (every new link would invalidate the one already in her inbox).

import type { HandlerCtx } from './http/handler.ts';
import { HttpError } from './http/responses.ts';

/** The one place the window lives. */
export const ADMIN_SEND_WINDOW_MS = 10 * 60 * 1000;

export type AdminSendType =
  'admin_invitation' | 'admin_signin_link' | 'admin_confirmation_resend' | 'admin_password_reset';

type SupabaseClient = HandlerCtx<unknown>['supabase'];

/** A normal result, not an error: nothing was sent because the same email went out moments ago. */
export interface AlreadySentResult {
  ok: true;
  outcome: 'already_sent';
  sentAt: string;
}

/**
 * The `created_at` of the newest email_log row for this person and type when it is
 * inside the window, else null. FAILS CLOSED: a read error aborts the send, because
 * treating it as "nothing sent yet" is how a person gets the same email twice.
 */
export async function findRecentAdminSend(
  supabase: SupabaseClient,
  personId: string,
  emailType: AdminSendType,
  now: number = Date.now()
): Promise<string | null> {
  const { data, error } = await supabase
    .from('email_log')
    .select('created_at')
    .eq('related_id', personId)
    .eq('email_type', emailType)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('admin send window: could not read email_log', { code: error.code });
    throw new HttpError(503, 'Could not check recent sends. Please try again.');
  }

  const createdAt = (data as { created_at?: string } | null)?.created_at;
  if (!createdAt) return null;
  const sentMs = Date.parse(createdAt);
  if (Number.isNaN(sentMs)) return null;
  return now - sentMs < ADMIN_SEND_WINDOW_MS ? createdAt : null;
}

/**
 * Records one accepted send. Never throws: the email is already out, and failing the
 * call would invite a second send. A failed insert is logged loudly instead.
 * `personId` is null only for a brand-new invite that has no people row yet.
 */
export async function recordAdminSend(
  supabase: SupabaseClient,
  row: {
    personId: string | null;
    emailType: AdminSendType;
    recipientEmail: string;
    resendMessageId: string | null;
  }
): Promise<void> {
  const { error } = await supabase.from('email_log').insert({
    recipient_email: row.recipientEmail,
    email_type: row.emailType,
    related_id: row.personId,
    resend_message_id: row.resendMessageId,
    status: 'sent',
  });
  if (error) {
    console.error('admin send window: sent but could not record in email_log', {
      emailType: row.emailType,
      code: error.code,
    });
  }
}

/** Time bucket for an Idempotency-Key: dedupes a double-submit inside a window, not a resend after it. */
export function adminSendBucket(now: number = Date.now()): number {
  return Math.floor(now / ADMIN_SEND_WINDOW_MS);
}
