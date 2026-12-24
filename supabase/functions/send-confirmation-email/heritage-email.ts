// Heritage confirmation email — Deno HTML builder, styled like the public Heritage page
// (MYK9-3401). Also the builder of last resort in renderConfirmationEmail.

import { clubColors } from './club-color.ts';
import { esc, formatDogLine, type ConfirmationEmailBaseData } from './confirmation-email-shared.ts';
import {
  BODY_FONT,
  emailLogoImg,
  emailRow,
  HEAD_FONT,
  renderPageMatchedEmail,
} from './page-matched-email.ts';

const PAPER = '#f8f4ea';
const PANEL = '#fdfbf6';
const INK = '#1a1612';
const HAIR = '#cfc0a2';
const CLARET = '#8a1818';

export interface HeritageEmailData extends ConfirmationEmailBaseData {
  /** The show's accent color, and the club's logo. */
  accentColor?: string | null;
  clubLogoUrl?: string | null;
  /** The one armband every run shares, when there is one. */
  armband?: string | null;
}

/** Mail clients drop SVG, so the crest of a club without a logo is a ruled box of its initials. */
function crest(clubName: string, color: string): string {
  const initials = clubName
    .split(/\s+/)
    .filter(word => /^[A-Z0-9]/.test(word) && word !== 'Club')
    .map(word => word[0])
    .slice(0, 3)
    .join('');
  if (!initials) return '';
  return `<div style="display:inline-block;min-width:46px;padding:12px 6px;border:3px double ${color};border-radius:4px 4px 26px 26px;font-family:${HEAD_FONT};font-size:17px;color:${color};">${esc(initials)}</div>`;
}

export function buildHeritageHtml(data: HeritageEmailData): string {
  const club = clubColors(data.accentColor, CLARET, PAPER);
  const logo = emailLogoImg(data.clubLogoUrl, data.clubName);
  const mark = logo || crest(data.clubName, club.ink);
  const numbers = [
    data.receiptNumber ? `Confirmation number ${esc(data.receiptNumber)}` : '',
    data.armband ? `<b>Armband ${esc(data.armband)}</b>` : '',
  ]
    .filter(Boolean)
    .join(' &middot; ');
  const masthead = emailRow(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${INK};"><tr><td style="padding:5px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${INK};"><tr><td align="center" style="padding:18px 12px;font-family:${HEAD_FONT};">
${mark ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr><td align="center">${mark}</td></tr></table>` : ''}
<div style="margin-top:8px;font-size:19px;font-weight:bold;">${esc(data.clubName)}</div>
<h1 style="margin:8px 0;font-family:${HEAD_FONT};font-size:32px;font-weight:normal;line-height:1.15;color:${club.ink};">Your entry is confirmed</h1>
<div style="font-size:16px;font-style:italic;line-height:1.5;">${esc(data.showTitle)}<br/>${esc(data.dateRange)}${numbers ? `<br/>${numbers}` : ''}</div>
</td></tr></table>
</td></tr></table>`,
    'padding-top:24px;'
  );

  const html = renderPageMatchedEmail({
    theme: {
      page: '#d9d2c2',
      paper: PAPER,
      panel: PANEL,
      ink: INK,
      rule: HAIR,
      accent: club.ink,
      bar: INK,
      headingStyle: `color:${club.ink};border-bottom:1px solid ${INK};`,
      cardBorder: `1px solid ${HAIR}`,
      buttonStyle: `background:${club.fill};color:${club.onFill};`,
      footer: { background: INK, style: `color:${PAPER};text-align:center;` },
      totalPrefix: 'Entry fees:',
      hideReceipt: true,
    },
    data,
    topRows: masthead,
    dogLine: formatDogLine(data, { callNameStyle: 'quoted' }),
    hasArmband: data.runs.some(run => run.armband),
    footerLines: [
      [data.clubEstablished ? `Est. ${data.clubEstablished}` : null, data.clubCity]
        .filter(Boolean)
        .join(' · '),
      `You received this because you entered ${data.showTitle}.`,
      data.memberClubLanguage,
    ],
  });
  // Heritage is serif throughout; the shared body sets its running text in Arial.
  return html.replaceAll(`font-family:${BODY_FONT}`, `font-family:${HEAD_FONT}`);
}
