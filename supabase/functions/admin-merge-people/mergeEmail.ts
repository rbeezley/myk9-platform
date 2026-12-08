// supabase/functions/admin-merge-people/mergeEmail.ts
//
// The one notice sent to every address either record held after a merge [MYK9-2885, D3].

import { brandedEmail, brandedEmailButton } from '../_shared/brandedEmail.ts';
import { escapeHtml } from '../admin-invite-user/inviteEmail.ts';

export const MERGE_EMAIL_SUBJECT = 'Your two myK9Show accounts were combined';
export const MERGE_EMAIL_TYPE = 'person_merged';

export function buildMergeEmailHtml({
  signInEmail,
  siteUrl,
}: {
  /** The sign-in that stays, or null when neither record had one. */
  signInEmail: string | null;
  siteUrl: string;
}): string {
  const supportUrl = escapeHtml(`${siteUrl.replace(/\/+$/, '')}/support`);
  const signIn = signInEmail
    ? `<p style="color:#1a1a1e;font-size:16px;line-height:1.6;">Sign in with <strong>${escapeHtml(signInEmail)}</strong> from now on. Your dogs, entries and roles are all there.</p>`
    : `<p style="color:#1a1a1e;font-size:16px;line-height:1.6;">Your dogs, entries and roles are now on one record.</p>`;

  return brandedEmail({
    title: 'Your two accounts were combined',
    body: `<p style="color:#1a1a1e;font-size:16px;line-height:1.6;">
        A myK9Show administrator combined two records for you into one.
      </p>
      ${signIn}
      <p style="color:#6b7280;font-size:14px;">Didn't expect this? Tell us and we can undo it.</p>
      ${brandedEmailButton(supportUrl, 'Contact support')}`,
  });
}
