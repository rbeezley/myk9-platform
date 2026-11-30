// supabase/functions/admin-generate-reset-link/resetEmail.ts
//
// Pure HTML builder for the password reset email an admin triggers (MYK9-2559).

import { escapeHtml } from '../admin-invite-user/inviteEmail.ts';

export const RESET_EMAIL_SUBJECT = 'Reset your myK9Show password';

export function buildAdminResetHtml({ actionUrl }: { actionUrl: string }): string {
  const brand = '#2563eb';
  const safeUrl = escapeHtml(actionUrl);

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;margin:0;padding:0;background-color:#f3f4f6;">
  <div style="max-width:600px;margin:20px auto;background:#fff;border-radius:8px;overflow:hidden;">
    <div style="background-color:${brand};padding:16px 24px;">
      <p style="color:#fff;font-size:20px;font-weight:600;margin:0;">myK9Show</p>
    </div>
    <div style="padding:32px 24px;">
      <h1 style="font-size:24px;margin:0 0 16px;color:#1a1a1e;">Reset your password</h1>
      <p style="color:#1a1a1e;font-size:16px;line-height:1.6;">
        A myK9Show administrator sent you this link so you can choose a new password.
      </p>
      <div style="text-align:center;margin:32px 0;">
        <a href="${safeUrl}" style="background-color:${brand};color:#fff;padding:12px 32px;border-radius:6px;font-weight:600;text-decoration:none;display:inline-block;">Choose a new password</a>
      </div>
      <p style="color:#6b7280;font-size:14px;">This link works once. If it no longer works, ask your myK9Show administrator to send a new one. If you did not expect this email, you can ignore it and your password stays the same.</p>
    </div>
    <div style="background-color:#f9fafb;padding:16px 24px;border-top:1px solid #e5e7eb;text-align:center;">
      <p style="color:#9ca3af;font-size:12px;margin:0;">&copy; ${new Date().getFullYear()} myK9Show</p>
    </div>
  </div>
</body></html>`;
}
