// supabase/functions/send-waitlist-invite/inviteEmail.ts
//
// Pure HTML builder for the waitlist invite. Split from the handler so it can be
// rendered without starting the edge-function server (MYK9-2652).

import { brandedEmail, brandedEmailButton } from '../_shared/brandedEmail.ts';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildInviteHtml(firstName: string, actionUrl: string): string {
  const safeName = escapeHtml(firstName);
  const safeUrl = escapeHtml(actionUrl);
  return brandedEmail({
    title: `You're in${safeName ? `, ${safeName}` : ''}.`,
    body: `<p style="color:#1a1a1e;font-size:16px;line-height:1.6;">
        Thanks for joining the myK9Show waitlist. Your early-access preview is ready —
        you can build your first show right now using the new show wizard, publish a
        premium landing page for it, accept mail-in entries, and send styled
        confirmation emails. The rest of the platform is still in development; this
        slice is the part that's ready for real use.
      </p>
      ${brandedEmailButton(safeUrl, 'Start setting up your show')}
      <p style="color:#6b7280;font-size:14px;">This sign-in link is single-use and expires in 24 hours. If it expires, reply and we'll send a fresh one.</p>`,
  });
}
