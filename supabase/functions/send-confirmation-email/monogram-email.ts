// Monogram confirmation email — Deno HTML builder, styled like the public Monogram page (MYK9-3400).

import { clubColors } from './club-color.ts';
import { esc, formatDogLine, type ConfirmationEmailBaseData } from './confirmation-email-shared.ts';
import {
  BODY_FONT,
  emailLogoImg,
  emailRow,
  HEAD_FONT,
  renderPageMatchedEmail,
} from './page-matched-email.ts';

const PAPER = '#f3eee4';
const PAPER_DEEP = '#ece5d4';
const INK = '#1c1815';
const BRONZE = '#664a1f';
const HAIR = '#c9b68e';
const DEFAULT_CLUB_COLOR = '#2b3a55';

export interface MonogramEmailData extends ConfirmationEmailBaseData {
  /** The club's initials, shown in a double ring when it has no hosted logo. */
  monogramLetters: string;
  /** The show's accent color, and the club's logo. */
  accentColor?: string | null;
  clubLogoUrl?: string | null;
}

export function buildMonogramHtml(data: MonogramEmailData): string {
  const club = clubColors(data.accentColor, DEFAULT_CLUB_COLOR, PAPER);
  const logo = emailLogoImg(data.clubLogoUrl, data.clubName);
  const letters = data.monogramLetters || '?';
  const letterSize = letters.length > 3 ? 16 : 20;
  const mark =
    logo ||
    `<div style="width:60px;height:60px;line-height:60px;border:3px double ${club.ink};border-radius:50%;text-align:center;font-family:${HEAD_FONT};font-size:${letterSize}px;color:${club.ink};">${esc(letters)}</div>`;
  const masthead = emailRow(
    `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr><td align="center">${mark}</td></tr></table>
<div style="margin-top:10px;font-family:${HEAD_FONT};font-size:22px;font-style:italic;line-height:1.25;">${esc(data.clubName)}</div>`,
    `background:${PAPER_DEEP};padding-top:20px;padding-bottom:20px;border-bottom:1px solid ${INK};`,
    `align="center" bgcolor="${PAPER_DEEP}"`
  );
  const headline = emailRow(
    `<div style="font-family:${HEAD_FONT};font-size:13px;font-weight:bold;color:${BRONZE};">${esc(data.receiptNumber ? `Your confirmation number is ${data.receiptNumber}` : 'Your entry is in')}</div>
<h1 style="margin:8px 0;font-family:${HEAD_FONT};font-size:34px;font-weight:normal;line-height:1.2;">Your entry is confirmed.</h1>
<div style="font-family:${HEAD_FONT};font-size:17px;font-style:italic;">${esc(data.showTitle)} · ${esc(data.dateRange)}</div>`,
    'padding-top:24px;',
    'align="center"'
  );

  const html = renderPageMatchedEmail({
    theme: {
      page: '#d9d1bf',
      paper: PAPER,
      panel: PAPER,
      ink: INK,
      rule: HAIR,
      accent: BRONZE,
      bar: INK,
      headingStyle: `font-style:italic;border-bottom:1px solid ${INK};`,
      cardBorder: `0;border-top:1px solid ${INK};border-bottom:1px solid ${INK}`,
      buttonStyle: `background:${club.fill};color:${club.onFill};`,
      footer: {
        background: PAPER_DEEP,
        style: `color:${INK};text-align:center;border-top:1px solid ${INK};`,
      },
    },
    data,
    topRows: masthead + headline,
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
  // Monogram is serif throughout; the shared body sets its running text in Arial.
  return html.replaceAll(`font-family:${BODY_FONT}`, `font-family:${HEAD_FONT}`);
}
