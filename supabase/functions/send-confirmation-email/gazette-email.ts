// Gazette confirmation email — Deno HTML builder, styled like the public Gazette page (MYK9-3402).

import { clubColors } from './club-color.ts';
import { esc, formatDogLine, type ConfirmationEmailBaseData } from './confirmation-email-shared.ts';
import {
  BODY_FONT,
  emailLogoImg,
  emailRow,
  HEAD_FONT,
  renderPageMatchedEmail,
} from './page-matched-email.ts';

const PAPER = '#f7f1e3';
const PANEL = '#ede5d2';
const INK = '#2a2520';
const HAIR = '#d3c5a5';
const BROWN = '#5e4330';

export interface GazetteEmailData extends ConfirmationEmailBaseData {
  /** The show's accent color, and the club's logo. */
  accentColor?: string | null;
  clubLogoUrl?: string | null;
  /** The one armband every run shares, when there is one. */
  armband?: string | null;
}

export function buildGazetteHtml(data: GazetteEmailData): string {
  const accent = clubColors(data.accentColor, BROWN, PAPER);
  const button = clubColors(data.accentColor, INK, PAPER);
  const logo = emailLogoImg(data.clubLogoUrl, data.clubName);
  const dateline = [
    data.clubCity ? esc(data.clubCity) : '',
    `<span style="white-space:nowrap;">${esc(data.dateRange)}</span>`,
    data.armband ? `<span style="white-space:nowrap;">Armband ${esc(data.armband)}</span>` : '',
  ]
    .filter(Boolean)
    .join(' &nbsp;|&nbsp; ');
  const number = data.receiptNumber ? `<br/>Confirmation number ${esc(data.receiptNumber)}` : '';
  const masthead = emailRow(
    `<div style="text-align:center;font-family:${HEAD_FONT};">
${logo ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 6px;"><tr><td align="center">${logo}</td></tr></table>` : ''}
<div style="font-size:22px;font-weight:bold;">${esc(data.clubName)}</div>
<div style="margin-top:8px;padding:5px 0;border-top:3px solid ${INK};border-bottom:1px solid ${INK};font-size:13px;font-weight:bold;">${dateline}</div>
<h1 style="margin:14px 0 6px;font-family:${HEAD_FONT};font-size:36px;line-height:1.15;">Your entry is confirmed</h1>
<div style="font-size:16px;font-style:italic;line-height:1.5;">${esc(data.showTitle)}${number}</div>
</div>`,
    'padding-top:24px;'
  );

  const html = renderPageMatchedEmail({
    theme: {
      page: '#ddd3bc',
      paper: PAPER,
      panel: PANEL,
      ink: INK,
      rule: HAIR,
      accent: accent.ink,
      bar: INK,
      headingStyle: `border-bottom:3px double ${INK};`,
      cardBorder: `1px solid ${HAIR}`,
      buttonStyle: `background:${button.fill};color:${button.onFill};`,
      footer: { background: PANEL, style: `color:${INK};border-top:3px double ${INK};` },
    },
    data,
    topRows: masthead,
    dogLine: formatDogLine(data, { callNameStyle: 'quoted' }),
    hasArmband: data.runs.some(run => run.armband),
    footerLines: [
      `You received this because you entered ${data.showTitle}.`,
      data.memberClubLanguage,
    ],
  });
  // Gazette is serif throughout; the shared body sets its running text in Arial.
  return html.replaceAll(`font-family:${BODY_FONT}`, `font-family:${HEAD_FONT}`);
}
