// Poster confirmation email — Deno HTML builder, styled like the public Poster page (MYK9-3369).

import { clubColors } from './club-color.ts';
import { esc, formatDogLine, type ConfirmationEmailBaseData } from './confirmation-email-shared.ts';
import {
  BODY_FONT,
  emailLogoImg,
  emailRow,
  HEAD_FONT,
  renderPageMatchedEmail,
} from './page-matched-email.ts';

const PAPER = '#f1e4c6';
const CREAM = '#fbf3df';
const NAVY = '#1d2b3a';
const HAIR = '#c9b68e';
const DEFAULT_CLUB_COLOR = '#1f5c4a';

export interface PosterEmailData extends ConfirmationEmailBaseData {
  /** Primary armband for the headline. Null when unassigned or the runs differ. */
  armband: string | null;
  licenseLanguage: string;
  /** The show's accent color, and the club's logo. */
  accentColor?: string | null;
  clubLogoUrl?: string | null;
}

export function buildPosterHtml(data: PosterEmailData): string {
  const club = clubColors(data.accentColor, DEFAULT_CLUB_COLOR, PAPER);
  const logo = emailLogoImg(data.clubLogoUrl, data.clubName);
  const armband = data.armband
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="background:${CREAM};border:2px dashed ${NAVY};padding:6px 34px;font-family:${BODY_FONT};font-size:13px;font-weight:bold;">Armband<br/><span style="font-family:${HEAD_FONT};font-size:34px;">${esc(data.armband)}</span></td></tr></table>`
    : '';
  const hero = emailRow(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:3px solid ${NAVY};background:${club.fill};"><tr><td style="padding:4px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAPER};border:2px solid ${NAVY};"><tr><td align="center" style="padding:18px 10px;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${logo ? `<td style="padding-right:8px;">${logo}</td>` : ''}<td style="font-family:${BODY_FONT};font-size:14px;font-weight:bold;">${esc(data.clubName)}</td></tr></table>
  <h1 style="margin:14px 0 12px;font-family:${HEAD_FONT};font-size:40px;line-height:1.1;color:${club.ink};">You&#8217;re in!</h1>
  ${armband}
  <div style="margin-top:12px;font-family:${BODY_FONT};font-size:15px;"><b>${esc(data.showTitle)}</b><br/>${esc(data.dateRange)}${data.clubCity ? ` · ${esc(data.clubCity)}` : ''}</div>
</td></tr></table>
</td></tr></table>`,
    'padding-top:32px;'
  );

  return renderPageMatchedEmail({
    theme: {
      page: '#e4d6b4',
      paper: PAPER,
      panel: CREAM,
      ink: NAVY,
      rule: HAIR,
      accent: club.ink,
      bar: NAVY,
      headingStyle: `color:${club.ink};border-bottom:5px solid ${NAVY};`,
      cardBorder: `2px solid ${NAVY}`,
      buttonStyle: `background:${club.fill};color:${club.onFill};border:2px solid ${NAVY};`,
    },
    data,
    topRows: hero,
    dogLine: formatDogLine(data, { callNameStyle: 'quoted' }),
    hasArmband: !!data.armband,
    footerLines: [
      data.memberClubLanguage,
      `You received this because you entered ${data.showTitle}.`,
      data.licenseLanguage,
    ],
  });
}
