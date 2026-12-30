// The email for an urgent alert no phone received (MYK9-3816). It carries only what the
// push may carry (the allowlisted kind and a verified show name) and a link to
// /admin/health. Never the alert's title or detail.

import { buildPagePayload } from './pageMessage.ts';

export interface AlertFallbackEmail {
  subject: string;
  html: string;
  /** One per alert, so a resend after a lost result write is dropped by the provider. */
  idempotencyKey: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildFallbackEmail(input: {
  id: string;
  kind: string | null;
  showName: string | null;
  siteUrl: string;
}): AlertFallbackEmail {
  // The push's own line, without its "Open myK9Show." tail or full stop.
  const what = buildPagePayload({ ...input, mode: 'page' }).body.replace(/\. Open myK9Show\.$/, '');
  const url = `${input.siteUrl.replace(/\/+$/, '')}/admin/health`;
  return {
    subject: `[myK9Show alert] ${what}`,
    html: `<p>${escapeHtml(what)}</p>
<p>No phone received this alert, so it was emailed instead.</p>
<p><a href="${escapeHtml(url)}">Open System Health</a></p>`,
    idempotencyKey: `operator-alert-${input.id}`,
  };
}
