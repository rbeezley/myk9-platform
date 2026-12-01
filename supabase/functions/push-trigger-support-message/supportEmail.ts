// supabase/functions/push-trigger-support-message/supportEmail.ts
//
// Pure HTML builder for the support-reply email. Split from the handler so it can
// be rendered without starting the edge-function server (MYK9-2652).

import { brandedEmail, brandedEmailButton, brandedEmailCallout } from '../_shared/brandedEmail.ts';

export function supportEmailHtml(input: {
  name: string;
  senderName: string;
  subject: string;
  preview: string;
  url: string;
}): string {
  return brandedEmail({
    title: 'Support update',
    body: `<p>Hi ${escapeHtml(input.name)},</p>
      <p>${escapeHtml(input.senderName)} replied to <strong>${escapeHtml(input.subject)}</strong>:</p>
      ${brandedEmailCallout(escapeHtml(input.preview))}
      ${brandedEmailButton(escapeHtml(input.url), 'Open ticket')}`,
    footerNote: 'Replies are handled in myK9Show.',
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
