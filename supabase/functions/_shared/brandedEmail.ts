// supabase/functions/_shared/brandedEmail.ts
//
// The ONE myK9Show email frame (MYK9-2652): terracotta header with the logo and
// wordmark, a white card, terracotta buttons and a quiet footer. Every platform
// email builds its body and hands it here, so a brand change is one edit.
//
// Not used by the exhibitor confirmation email (send-confirmation-email/*-email.ts):
// that one wears the club's chosen show style, matched to its public show page.
//
// Both edge-function trees send email (supabase/functions and the card receipt in
// apps/myk9show/supabase/functions/stripe-webhook). Each deploys on its own, so each
// carries a copy; brandedEmail.test.ts keeps the two byte-identical.
//
// Pure: no imports, no Deno or DOM APIs. Every argument is HTML the caller has
// already escaped; nothing here escapes again.

/** Terracotta, 5.8:1 against white: WCAG AA for the white header text and for links. */
export const EMAIL_BRAND_COLOR = '#a8472d';
/** Pale terracotta behind a callout. */
const EMAIL_BRAND_TINT = '#fbf1ed';
/** Text on the tint: 8.2:1. */
const EMAIL_BRAND_INK = '#7a321f';
export const EMAIL_LOGO_URL = 'https://myk9show.com/pwa-192x192.png';

const INK = '#1a1a1e';
const MUTED = '#6b7280';
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";

export interface BrandedEmailOptions {
  /** The card heading. Omit when the body opens with its own heading. */
  title?: string;
  body: string;
  /** One short line above the copyright, e.g. why the reader got this email. */
  footerNote?: string;
  /**
   * The inbox preview line (MYK9-2654): hidden text first in the body, so Gmail shows it
   * beside the subject instead of the wordmark. Pre-escaped; omit and nothing is added.
   */
  preview?: string;
}

/** Hidden preheader plus padding, so the client does not pull the wordmark into the preview. */
function preheaderHtml(preview: string): string {
  const pad = '&#847;&zwnj;&nbsp;'.repeat(90);
  return `<div style="display: none; max-height: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: #f3f4f6; opacity: 0;">${preview}${pad}</div>
  `;
}

export function brandedEmail({ title, body, footerNote, preview }: BrandedEmailOptions): string {
  const heading = title
    ? `<h1 style="font-size: 24px; line-height: 1.3; margin: 0 0 16px; color: ${INK};">${title}</h1>`
    : '';
  const note = footerNote
    ? `<p style="color: ${MUTED}; font-size: 14px; margin: 0 0 8px;">${footerNote}</p>`
    : '';
  const preheader = preview ? preheaderHtml(preview) : '';
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="font-family: ${FONT}; margin: 0; padding: 0; background-color: #f3f4f6; color: ${INK}; line-height: 1.6;">
  ${preheader}<div style="max-width: 600px; margin: 20px auto; background: #fff; border-radius: 8px; overflow: hidden;">
    <div style="background-color: ${EMAIL_BRAND_COLOR}; padding: 16px 24px;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0">
        <tr>
          <td style="padding-right: 12px;">
            <img src="${EMAIL_LOGO_URL}" alt="" width="44" height="44" style="display: block; width: 44px; height: 44px; border: 0; border-radius: 10px;">
          </td>
          <td>
            <p style="color: #fff; font-size: 20px; font-weight: 600; margin: 0;">myK9Show</p>
          </td>
        </tr>
      </table>
    </div>
    <div style="padding: 32px 24px;">
      ${heading}
      ${body}
    </div>
    <div style="background-color: #f9fafb; padding: 16px 24px; border-top: 1px solid #e5e7eb; text-align: center;">
      ${note}
      <p style="color: ${MUTED}; font-size: 12px; margin: 0;">&copy; ${new Date().getFullYear()} myK9Show. All rights reserved.</p>
    </div>
  </div>
</body>
</html>`;
}

/** The terracotta call-to-action button, centred. `href` and `label` are pre-escaped. */
export function brandedEmailButton(href: string, label: string): string {
  return `<div style="text-align: center; margin: 32px 0;">
      <a href="${href}" style="background-color: ${EMAIL_BRAND_COLOR}; color: #fff; padding: 12px 32px; border-radius: 6px; font-weight: 600; text-decoration: none; display: inline-block;">${label}</a>
    </div>`;
}

/** A quoted message or note: terracotta rule on a pale tint. `inner` is pre-escaped HTML. */
export function brandedEmailCallout(inner: string): string {
  return `<div style="background-color: ${EMAIL_BRAND_TINT}; border-left: 4px solid ${EMAIL_BRAND_COLOR}; border-radius: 6px; padding: 12px 16px; margin: 16px 0; color: ${EMAIL_BRAND_INK};">${inner}</div>`;
}

/** A labelled note, e.g. "From the show secretary". `label` and `text` are pre-escaped. */
export function brandedEmailNote(label: string, text: string): string {
  return brandedEmailCallout(
    `<p style="margin: 0 0 4px; font-weight: 600; font-size: 14px;">${label}</p><p style="margin: 0; font-size: 15px; line-height: 24px; white-space: pre-line;">${text}</p>`
  );
}

/** Inline link style, for templates that write their own `<a>`. */
export const BRANDED_EMAIL_LINK_STYLE = `color: ${EMAIL_BRAND_COLOR};`;
