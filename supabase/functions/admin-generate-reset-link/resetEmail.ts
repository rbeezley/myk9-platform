// supabase/functions/admin-generate-reset-link/resetEmail.ts
//
// Pure HTML builder for the password reset email an admin triggers (MYK9-2559).

import { brandedEmail, brandedEmailButton } from '../_shared/brandedEmail.ts';
import { escapeHtml } from '../admin-invite-user/inviteEmail.ts';

export const RESET_EMAIL_SUBJECT = 'Reset your myK9Show password';

export function buildAdminResetHtml({ actionUrl }: { actionUrl: string }): string {
  const safeUrl = escapeHtml(actionUrl);

  return brandedEmail({
    title: 'Reset your password',
    body: `<p style="color:#1a1a1e;font-size:16px;line-height:1.6;">
        A myK9Show administrator sent you this link so you can choose a new password.
      </p>
      ${brandedEmailButton(safeUrl, 'Choose a new password')}
      <p style="color:#6b7280;font-size:14px;">This link works once. If it no longer works, ask your myK9Show administrator to send a new one. If you did not expect this email, you can ignore it and your password stays the same.</p>`,
  });
}
