// supabase/functions/admin-invite-user/inviteEmail.ts
//
// Pure HTML builder for the admin invitation email. Split from the handler so
// it can be asserted directly (escaping, link placement) without standing up a
// Supabase client — the same split send-waitlist-invite uses for its template.

import { brandedEmail, brandedEmailButton } from '../_shared/brandedEmail.ts';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const SIGNIN_EMAIL_SUBJECT = 'Your sign-in link for myK9Show';

/** Sign-in link body for an existing account: no invitation, no password setup. */
export function buildAdminSignInHtml({
  firstName,
  actionUrl,
}: {
  firstName: string;
  actionUrl: string;
}): string {
  const safeName = escapeHtml(firstName.trim());
  const safeUrl = escapeHtml(actionUrl);

  return brandedEmail({
    title: `Your sign-in link${safeName ? `, ${safeName}` : ''}.`,
    body: `<p style="color:#1a1a1e;font-size:16px;line-height:1.6;">
        A myK9Show administrator sent you a link to sign in to your account.
        Use the button below to sign in.
      </p>
      ${brandedEmailButton(safeUrl, 'Sign in')}
      <p style="color:#6b7280;font-size:14px;">This link works once. If it no longer works, ask your myK9Show administrator to send a new one. If you did not expect this email, you can ignore it.</p>`,
  });
}

/**
 * Invitation email body.
 *
 * `roleLabels` is shown to the recipient so the invite explains WHY they are
 * being asked to join — "you have been added as a secretary" reads very
 * differently from an unexplained link, and this is a cold email to someone who
 * may never have heard of the platform.
 */
export function buildAdminInviteHtml({
  firstName,
  actionUrl,
  inviterName,
  roleLabels,
}: {
  firstName: string;
  actionUrl: string;
  inviterName: string;
  roleLabels: string[];
}): string {
  const safeName = escapeHtml(firstName.trim());
  const safeUrl = escapeHtml(actionUrl);
  const safeInviter = escapeHtml(inviterName.trim());

  const roles = roleLabels
    .map(role => escapeHtml(role.replace(/_/g, ' ')))
    .filter(role => role.length > 0);

  const roleSentence =
    roles.length > 0
      ? `<p style="color:#1a1a1e;font-size:16px;line-height:1.6;">You have been added as <strong>${roles.join(', ')}</strong>.</p>`
      : '';

  return brandedEmail({
    title: `You've been invited${safeName ? `, ${safeName}` : ''}.`,
    body: `<p style="color:#1a1a1e;font-size:16px;line-height:1.6;">
        ${safeInviter ? `${safeInviter} has invited you` : 'You have been invited'} to myK9Show,
        the platform clubs use to run dog shows &mdash; entries, running order, scoring and results.
      </p>
      ${roleSentence}
      <p style="color:#1a1a1e;font-size:16px;line-height:1.6;">
        Use the button below to accept the invitation and choose your password.
      </p>
      ${brandedEmailButton(safeUrl, 'Accept invitation')}
      <p style="color:#6b7280;font-size:14px;">This invitation link works once. If it no longer works, ask the person who invited you to send a new one.</p>`,
  });
}
