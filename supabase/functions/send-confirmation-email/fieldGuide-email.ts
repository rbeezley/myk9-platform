// Field Guide confirmation email — Deno HTML builder, styled like the public Field Guide page
// (MYK9-3399).

import { clubColors } from './club-color.ts';
import { esc, formatDogLine, type ConfirmationEmailBaseData } from './confirmation-email-shared.ts';
import { BODY_FONT, emailLogoImg, emailRow, renderPageMatchedEmail } from './page-matched-email.ts';

const HEAD_FONT = "'Trebuchet MS', Arial, sans-serif";
const PINE = '#23533a';
const CREAM = '#fbf5e6';
const INK = '#1d2a22';
const RUST = '#ad4413';
const TAN = '#d9c9a2';

export interface FieldGuideEmailData extends ConfirmationEmailBaseData {
  licenseLanguage: string;
  /** The show's accent color, and the club's logo. */
  accentColor?: string | null;
  clubLogoUrl?: string | null;
}

export function buildFieldGuideHtml(data: FieldGuideEmailData): string {
  const club = clubColors(data.accentColor, PINE, CREAM);
  const logo = emailLogoImg(data.clubLogoUrl, data.clubName);
  const masthead = emailRow(
    `${logo ? `<div style="padding-bottom:8px;">${logo}</div>` : ''}<div style="font-family:${HEAD_FONT};font-size:21px;font-weight:bold;line-height:1.2;color:${club.onFill};">${esc(data.clubName)}</div>`,
    `background:${club.fill};padding-top:20px;padding-bottom:20px;`,
    `bgcolor="${club.fill}"`
  );
  const headline = emailRow(
    `${data.receiptNumber ? `<div style="font-family:${BODY_FONT};font-size:13px;font-weight:bold;color:${RUST};">Your confirmation number is ${esc(data.receiptNumber)}</div>` : ''}
<h1 style="margin:8px 0;font-family:${HEAD_FONT};font-size:34px;line-height:1.15;color:${club.ink};">Your entry is confirmed.</h1>
<div style="font-family:${BODY_FONT};font-size:16px;">${esc(data.showTitle)} · ${esc(data.dateRange)}</div>`,
    'padding-top:24px;'
  );

  return renderPageMatchedEmail({
    theme: {
      page: '#e9dfc4',
      paper: CREAM,
      panel: '#ffffff',
      ink: INK,
      rule: TAN,
      accent: RUST,
      bar: club.fill,
      onBar: club.onFill,
      headingStyle: `color:${club.ink};border-bottom:3px solid ${club.ink};`,
      cardBorder: `1px solid ${TAN}`,
      buttonStyle: `background:${RUST};color:#ffffff;border-radius:8px;`,
      headFont: HEAD_FONT,
    },
    data,
    topRows: masthead + headline,
    dogLine: formatDogLine(data, { callNameStyle: 'quoted' }),
    hasArmband: data.runs.some(run => run.armband),
    footerLines: [
      data.memberClubLanguage,
      `You received this because you entered ${data.showTitle}.`,
      data.licenseLanguage,
    ],
  });
}
