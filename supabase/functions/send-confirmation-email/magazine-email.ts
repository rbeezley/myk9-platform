// Magazine confirmation email — Deno HTML builder, styled like the public Magazine page (MYK9-3369).

import { esc, formatDogLine, type ConfirmationEmailBaseData } from './confirmation-email-shared.ts';
import {
  BODY_FONT,
  emailLogoImg,
  emailRow,
  HEAD_FONT,
  renderPageMatchedEmail,
} from './page-matched-email.ts';

const GREEN = '#17352c';
const RUST = '#b23a1e';
const RUST_DEEP = '#8f2c14';
const GOLD = '#9a7b45';
const PAPER = '#f7f3e6';

export interface MagazineEmailData extends ConfirmationEmailBaseData {
  /** e.g. "License № 2026-2841" — optional fine-print line in the footer. */
  licenseReference: string | null;
  clubLogoUrl?: string | null;
}

export function buildMagazineHtml(data: MagazineEmailData): string {
  const logo = emailLogoImg(data.clubLogoUrl, data.clubName);
  const masthead = emailRow(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="52">${logo}</td><td align="center" style="font-family:${HEAD_FONT};font-size:24px;font-weight:bold;line-height:1.2;color:#f7f1e3;">${esc(data.clubName)}</td><td width="52"></td></tr></table>`,
    `background:${GREEN};padding-top:18px;padding-bottom:18px;border-bottom:4px double ${GOLD};`,
    `bgcolor="${GREEN}"`
  );
  const headline = emailRow(
    `<div style="font-family:${BODY_FONT};font-size:13px;font-weight:bold;color:${RUST_DEEP};">${esc(data.receiptNumber ? `Confirmed · Entry № ${data.receiptNumber}` : 'Confirmed · Entry received')}</div>
<h1 style="margin:8px 0;font-family:${HEAD_FONT};font-size:36px;line-height:1.15;color:${GREEN};">Your entry is <em style="color:${RUST_DEEP};">confirmed</em>.</h1>
<div style="font-family:${HEAD_FONT};font-size:17px;font-style:italic;">${esc(data.showTitle)} · ${esc(data.dateRange)}</div>`,
    'padding-top:24px;'
  );

  return renderPageMatchedEmail({
    theme: {
      page: '#e6dfcc',
      paper: PAPER,
      panel: '#fdfaf0',
      ink: '#1d211e',
      rule: GOLD,
      accent: RUST_DEEP,
      bar: GREEN,
      headingStyle: `font-style:italic;color:${GREEN};border-bottom:1px solid ${GOLD};`,
      cardBorder: `1px solid ${GOLD}`,
      buttonStyle: `background:${RUST};color:#ffffff;`,
    },
    data,
    topRows: masthead + headline,
    dogLine: formatDogLine(data, { callNameStyle: 'quoted' }),
    hasArmband: data.runs.some(run => run.armband),
    footerLines: [
      [data.clubEstablished, data.clubCity, data.memberClubLanguage].filter(Boolean).join(' · '),
      `You received this because you entered ${data.showTitle}.`,
      data.licenseReference,
    ],
  });
}
