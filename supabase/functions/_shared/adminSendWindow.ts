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
 * Types whose links live in the SAME GoTrue token field, so the newest one replaces the
 * older. A sign-in (magic) link and a recovery link share the recovery token; an
 * invitation and a confirmation resend share the confirmation token (the second is
 * inferred from GoTrue's behaviour, not verified here). A repeat is only "already sent"
 * when the newest send in the family is the SAME type: a newer send of the other type
 * replaced the old link, so sending again is correct.
 */
const TOKEN_FAMILIES: ReadonlyArray<readonly AdminSendType[]> = [
  ['admin_signin_link', 'admin_password_reset'],
  ['admin_invitation', 'admin_confirmation_resend'],
];

function tokenFamily(emailType: AdminSendType): readonly AdminSendType[] {
  return TOKEN_FAMILIES.find(family => family.includes(emailType)) ?? [emailType];
}

/**
 * The `created_at` of the newest email_log row in this type's token family when that row
 * is of this type and inside the window, else null. FAILS CLOSED: a read error aborts the
 * send, because treating it as "nothing sent yet" is how a person gets the same email twice.
 */
export async function findRecentAdminSend(
  supabase: SupabaseClient,
  personId: string,
  emailType: AdminSendType,
  now: number = Date.now()
): Promise<string | null> {
  const { data, error } = await supabase
    .from('email_log')
    .select('created_at, email_type')
    .eq('related_id', personId)
    .in('email_type', [...tokenFamily(emailType)])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('admin send window: could not read email_log', { code: error.code });
    throw new HttpError(503, 'Could not check recent sends. Please try again.');
  }

  const newest = data as { created_at?: string; email_type?: string } | null;
  if (!newest?.created_at || newest.email_type !== emailType) return null;
  const sentMs = Date.parse(newest.created_at);
  if (Number.isNaN(sentMs)) return null;
  return now - sentMs < ADMIN_SEND_WINDOW_MS ? newest.created_at : null;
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
