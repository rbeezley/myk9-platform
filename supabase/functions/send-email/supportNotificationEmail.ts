import { brandedEmail, brandedEmailButton, brandedEmailCallout } from '../_shared/brandedEmail.ts';

interface WithCc {
  cc?: string[];
}

export interface SupportNotificationData extends WithCc {
  type: 'support_notification';
  to: string;
  name: string;
  ticketId: string;
  ticketSubject: string;
  senderName: string;
  preview: string;
  actionUrl: string;
}

export function generateSupportNotificationEmail(data: SupportNotificationData): string {
  return brandedEmail({
    title: 'Support update',
    body: `<p style="margin: 0 0 12px;">Hi ${escapeHtml(data.name)},</p>
        <p style="margin: 0 0 16px;"><strong>${escapeHtml(data.senderName)}</strong> replied to <strong>${escapeHtml(data.ticketSubject)}</strong>.</p>
        ${brandedEmailCallout(escapeHtml(data.preview))}
        ${brandedEmailButton(escapeHtml(data.actionUrl), 'Open ticket')}`,
    footerNote: 'Replies are handled in myK9Show.',
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
