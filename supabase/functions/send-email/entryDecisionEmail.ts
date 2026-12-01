// The entry decision email's HTML (send-email). Deno-free so vitest can import it.

import { brandedEmail, brandedEmailNote } from '../_shared/brandedEmail.ts';

// Types for email data
// Optional CC field shared by all email types
export interface WithCc {
  cc?: string[];
}

export interface EntryDecisionData extends WithCc {
  type: 'entry_decision';
  to: string;
  exhibitorName: string;
  showName: string;
  showDate: string;
  registrationId?: string;
  message?: string;
  amountDue?: number;
  entries: Array<{
    /** MYK9-2506: the server sends to these entries' one owner. */
    entryId: string;
    dogName: string;
    className: string;
    status:
      | 'accepted'
      | 'not_accepted'
      | 'waitlisted'
      | 'withdrawn'
      | 'scratched'
      | 'missing_info'
      | 'pending';
    armbandNumber?: string;
  }>;
}

/**
 * Generate entry decision email HTML
 */

export function generateEntryDecisionEmail(data: EntryDecisionData): string {
  const statusStyles: Record<string, { bg: string; color: string; label: string }> = {
    accepted: { bg: '#d1fae5', color: '#065f46', label: 'Accepted' },
    not_accepted: { bg: '#fee2e2', color: '#7f1d1d', label: 'Not Accepted' },
    waitlisted: { bg: '#fef3c7', color: '#78350f', label: 'Waitlisted' },
    withdrawn: { bg: '#f3f4f6', color: '#374151', label: 'Withdrawn' },
    // MYK9-2506: the app sends 'scratched'; it read "Pending" before it had a label.
    scratched: { bg: '#f3f4f6', color: '#374151', label: 'Scratched' },
    missing_info: { bg: '#fef3c7', color: '#78350f', label: 'Missing Info' },
    pending: { bg: '#f3f4f6', color: '#374151', label: 'Pending' },
  };

  const entriesHtml = data.entries
    .map(e => {
      const s = statusStyles[e.status] ?? statusStyles.pending;
      return `<tr>
      <td style="padding: 10px 0; border-bottom: 1px solid #f3f4f6; font-weight: 500;">${escapeHtml(e.dogName)}</td>
      <td style="padding: 10px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280;">${escapeHtml(e.className)}</td>
      <td style="padding: 10px 0; border-bottom: 1px solid #f3f4f6; text-align: center;">
        <span style="background-color: ${s.bg}; color: ${s.color}; padding: 2px 8px; border-radius: 9999px; font-size: 12px; font-weight: 600;">${s.label}</span>
      </td>
      <td style="padding: 10px 0; border-bottom: 1px solid #f3f4f6; text-align: right; color: #6b7280; font-size: 14px;">${e.armbandNumber ? `#${escapeHtml(e.armbandNumber)}` : ''}</td>
    </tr>`;
    })
    .join('');

  const hasWaitlisted = data.entries.some(e => e.status === 'waitlisted');
  const hasNotAccepted = data.entries.some(e => e.status === 'not_accepted');
  const hasMissingInfo = data.entries.some(e => e.status === 'missing_info');

  return brandedEmail({
    title: 'Your entry decision',
    preview: entryDecisionPreview(data, statusStyles),
    body: `<p style="margin: 0 0 8px;">Hi ${escapeHtml(data.exhibitorName)},</p>
        <p style="margin: 0 0 24px;">Here is the decision for your entries at <strong>${escapeHtml(data.showName)}</strong>${data.showDate ? ` on ${escapeHtml(data.showDate)}` : ''}.</p>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
          <thead>
            <tr>
              <th style="text-align: left; padding: 8px 0; border-bottom: 2px solid #e5e7eb; font-size: 14px; color: #6b7280; font-weight: 600;">Dog</th>
              <th style="text-align: left; padding: 8px 0; border-bottom: 2px solid #e5e7eb; font-size: 14px; color: #6b7280; font-weight: 600;">Class</th>
              <th style="text-align: center; padding: 8px 0; border-bottom: 2px solid #e5e7eb; font-size: 14px; color: #6b7280; font-weight: 600;">Status</th>
              <th style="text-align: right; padding: 8px 0; border-bottom: 2px solid #e5e7eb; font-size: 14px; color: #6b7280; font-weight: 600;">Armband</th>
            </tr>
          </thead>
          <tbody>${entriesHtml}</tbody>
        </table>
        ${
          data.amountDue !== undefined
            ? `
        <div style="background-color: #f9fafb; border-radius: 6px; padding: 16px; margin-top: 20px; border: 1px solid #e5e7eb; display: flex; justify-content: space-between; align-items: center;">
          <span style="font-weight: 600; font-size: 15px; color: #1f2937;">Amount Due</span>
          <span style="font-weight: 700; font-size: 18px; color: #1f2937;">$${data.amountDue.toFixed(2)}</span>
        </div>`
            : ''
        }
        ${data.message ? brandedEmailNote('From the show secretary', escapeHtml(data.message)) : ''}
        ${hasWaitlisted ? `<p style="color: #6b7280; font-size: 14px; margin-top: 16px;">Waitlisted entries: you'll be notified if a spot opens up.</p>` : ''}
        ${hasNotAccepted ? `<p style="color: #6b7280; font-size: 14px; margin-top: 8px;">If you have questions about an entry that was not accepted, please contact the show secretary.</p>` : ''}
        ${hasMissingInfo ? `<p style="color: #78350f; font-size: 14px; margin-top: 8px;">One or more entries require additional information — please see the secretary's message above.</p>` : ''}`,
    footerNote: 'This email was sent by myK9Show',
  });
}

/**
 * The inbox preview line (MYK9-2654): one entry names its dog and class; several are
 * counted by decision. Escaped.
 */
function entryDecisionPreview(
  data: EntryDecisionData,
  styles: Record<string, { label: string }>
): string {
  const label = (status: string) => (styles[status] ?? styles.pending).label.toLowerCase();
  const [only] = data.entries;
  if (data.entries.length === 1 && only) {
    const verb = only.status === 'missing_info' ? 'needs more info' : `is ${label(only.status)}`;
    return escapeHtml(`${only.dogName} ${verb} for ${only.className}.`);
  }
  const counts = new Map<string, number>();
  for (const e of data.entries) counts.set(e.status, (counts.get(e.status) ?? 0) + 1);
  const summary = [...counts].map(([status, n]) => `${n} ${label(status)}`).join(', ');
  return escapeHtml(`Your entry decision for ${data.showName}: ${summary}.`);
}

/**
 * Escape HTML special characters
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
