// Headline confirmation email: Deno HTML builder, set like the public Headline page (MYK9-3404).

import { clubColors } from './club-color.ts';
import { esc, formatDogLine, type ConfirmationEmailBaseData } from './confirmation-email-shared.ts';
import { emailLogoImg, emailRow, renderPageMatchedEmail } from './page-matched-email.ts';

const PAPER = '#f5f4ed';
const PANEL = '#fcfbf8';
const INK = '#141413';
const HAIR = '#d8d5c8';
const TERRACOTTA = '#a4482a';
const TERRACOTTA_RULE = '#c96442';
const SANS = 'Arial, sans-serif';

export interface HeadlineEmailData extends ConfirmationEmailBaseData {
  /** The show's accent color, and the club's logo. */
  accentColor?: string | null;
  clubLogoUrl?: string | null;
  /** The one armband every run shares, when there is one. */
  armband?: string | null;
}

export function buildHeadlineHtml(data: HeadlineEmailData): string {
  const accent = clubColors(data.accentColor, TERRACOTTA, PAPER);
  // The bar and the full stop take the lighter terracotta unless the club has its own color.
  const rule = data.accentColor ? accent.fill : TERRACOTTA_RULE;
  const logo = emailLogoImg(data.clubLogoUrl, data.clubName);
  const when = [data.dateRange, data.clubCity].filter(Boolean).map(esc).join(' &middot; ');
  const numbers = [
    data.armband ? `<b style="font-size:19px;">Armband ${esc(data.armband)}</b>` : '',
    data.receiptNumber
      ? `<span style="font-size:15px;">Confirmation number ${esc(data.receiptNumber)}</span>`
      : '',
  ]
    .filter(Boolean)
    .join(' &middot; ');

  const masthead =
    `<tr><td bgcolor="${rule}" style="height:8px;line-height:8px;font-size:0;background:${rule};">&nbsp;</td></tr>` +
    emailRow(
      `<div style="font-family:${SANS};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:3px double ${INK};"><tr>
${logo ? `<td width="60" style="padding-bottom:14px;">${logo}</td>` : ''}
<td style="padding-bottom:14px;font-family:${SANS};font-size:21px;font-weight:bold;">${esc(data.clubName)}</td>
</tr></table>
<h1 style="margin:20px 0 10px;font-family:${SANS};font-size:36px;line-height:1.15;">Your entry is confirmed<span style="color:${accent.ink};">.</span></h1>
<div style="font-size:16px;line-height:1.5;">${esc(data.showTitle)}<br/>${when}</div>
${numbers ? `<div style="margin-top:16px;padding:10px 0;border-top:2px solid ${INK};border-bottom:2px solid ${INK};">${numbers}</div>` : ''}
</div>`,
      'padding-top:24px;'
    );

  return renderPageMatchedEmail({
    theme: {
      page: '#dedccf',
      paper: PAPER,
      panel: PANEL,
      ink: INK,
      rule: HAIR,
      accent: accent.ink,
      bar: INK,
      headFont: SANS,
      headingStyle: `border-bottom:3px double ${INK};`,
      cardBorder: `1px solid ${HAIR}`,
      buttonStyle: `background:${INK};color:${PAPER};`,
      footer: { background: '#e8e6de', style: `color:${INK};` },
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
}
