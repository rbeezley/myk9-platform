// Banner confirmation email — Deno HTML builder, styled like the public Banner page (MYK9-3403).
// The colors come from `_shared/bannerBrandColors.ts`, the same module the web page uses, so any
// club color stays readable (MYK9-765).

import { deriveBannerBrandColors } from '../_shared/bannerBrandColors.ts';
import { esc, formatDogLine, type ConfirmationEmailBaseData } from './confirmation-email-shared.ts';
import {
  BODY_FONT,
  clubInitials,
  emailLogoImg,
  emailRow,
  renderPageMatchedEmail,
} from './page-matched-email.ts';

const INK = '#111111';
const HAIR = '#d8d8d4';
const DISPLAY = "'Inter Tight', Arial, sans-serif";

export interface BannerEmailData extends ConfirmationEmailBaseData {
  /** The club's color as stored; the builder validates it and falls back to teal. */
  brandColor: string;
  clubLogoUrl?: string | null;
  /** The one armband every run shares, when there is one. */
  armband?: string | null;
}

export function buildBannerHtml(data: BannerEmailData): string {
  const { flag, flagText, textOnFlag } = deriveBannerBrandColors(data.brandColor);
  // The armband box reverses the band: white on a dark flag, ink on a light one.
  const onBox = textOnFlag === '#ffffff' ? flagText : '#ffffff';
  const logo = emailLogoImg(data.clubLogoUrl, data.clubName);
  const initials = clubInitials(data.clubName);
  const mark = logo
    ? `<span style="display:block;padding:4px;background:#ffffff;">${logo}</span>`
    : initials
      ? `<span style="display:block;min-width:40px;padding:11px 4px;border-radius:24px;text-align:center;font-family:${DISPLAY};font-size:13px;font-weight:bold;background:${textOnFlag};color:${onBox};">${esc(initials)}</span>`
      : '';
  const armband = data.armband
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;"><tr><td bgcolor="${textOnFlag}" style="padding:8px 14px;background:${textOnFlag};font-family:${DISPLAY};font-size:19px;font-weight:bold;color:${onBox};">Armband ${esc(data.armband)}</td></tr></table>`
    : '';
  const number = data.receiptNumber
    ? `<div style="margin-top:10px;font-family:${BODY_FONT};font-size:14px;">Confirmation number ${esc(data.receiptNumber)}</div>`
    : '';
  const where = [data.dateRange, data.clubCity].filter(Boolean).map(esc).join(' &middot; ');
  const masthead = emailRow(
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${mark ? `<td style="padding-right:12px;">${mark}</td>` : ''}<td style="font-family:${DISPLAY};font-size:20px;font-weight:bold;">${esc(data.clubName)}</td></tr></table>
<h1 style="margin:18px 0 8px;font-family:${DISPLAY};font-size:36px;line-height:1.15;color:${textOnFlag};">Your entry is confirmed</h1>
<div style="font-family:${BODY_FONT};font-size:16px;line-height:1.5;">${esc(data.showTitle)}<br/>${where}</div>
${armband}${number}`,
    `padding-top:26px;padding-bottom:24px;background:${flag};color:${textOnFlag};`,
    `bgcolor="${flag}"`
  );

  return renderPageMatchedEmail({
    theme: {
      page: '#deded9',
      paper: '#ffffff',
      panel: '#f0eeea',
      ink: INK,
      rule: HAIR,
      accent: flagText,
      bar: INK,
      headFont: DISPLAY,
      headingStyle: `border-bottom:2px solid ${INK};`,
      cardBorder: `1px solid ${HAIR}`,
      buttonStyle: `background:${flag};color:${textOnFlag};`,
      footer: { background: INK, style: 'color:#ffffff;' },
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
