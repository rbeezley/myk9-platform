// MYK9-3369: the body the styled confirmation emails share. Each style supplies its
// colors and its own top block. Table layout and Georgia/Arial only, so Gmail and Outlook show the
// same thing; phones get the judge under the class and tighter side padding.

import {
  esc,
  escMultiline,
  formatRunCountLabel,
  hasOnTheDayDetails,
  renderSecretaryNoteBlock,
  type ConfirmationEmailBaseData,
  type ConfirmationEmailRunRow,
} from './confirmation-email-shared.ts';
import { renderVenueMapBlock } from './venue-directions.ts';

export const HEAD_FONT = 'Georgia, serif';
export const BODY_FONT = 'Arial, sans-serif';

export interface PageEmailTheme {
  /** Behind the message. */
  page: string;
  paper: string;
  /** Inside the dog card. */
  panel: string;
  ink: string;
  /** Hairlines between rows. */
  rule: string;
  /** Labels, trial numbers, total and links. */
  accent: string;
  /** The footer band and the rule under the run headings. */
  bar: string;
  headingStyle: string;
  cardBorder: string;
  buttonStyle: string;
  /** Text on `bar`, for a style whose bar is the club's own color. */
  onBar?: string;
  /** A style whose headings are not serif. */
  headFont?: string;
  /** A light footer in place of the `bar` band. `style` sets its text color and alignment. */
  footer?: { background: string; style: string };
  /** Words before the total, for a style that names it. */
  totalPrefix?: string;
  /** For a style whose masthead does not state the confirmation number. */
  numberBesideTotal?: boolean;
}

/** Only a hosted image: mail clients block the `data:` URLs uploaded logos are stored as. */
export function emailLogoImg(logoUrl: string | null | undefined, clubName: string): string {
  if (!logoUrl || !/^https:\/\//i.test(logoUrl)) return '';
  return `<img src="${esc(logoUrl)}" width="48" height="48" alt="${esc(clubName)} logo" style="display:block;width:48px;height:48px;object-fit:contain;border:0;"/>`;
}

/** A club without a logo is marked by its initials; mail clients drop SVG. */
export function clubInitials(clubName: string): string {
  return clubName
    .split(/\s+/)
    .filter(word => /^[A-Z0-9]/.test(word) && word !== 'Club')
    .map(word => word[0])
    .slice(0, 3)
    .join('');
}

export function emailRow(inner: string, style = 'padding-top:20px;', attrs = ''): string {
  return `<tr><td class="mk-pad" ${attrs} style="padding-left:32px;padding-right:32px;${style}">${inner}</td></tr>`;
}

const headFont = (theme: PageEmailTheme) => theme.headFont ?? HEAD_FONT;

function heading(theme: PageEmailTheme, title: string): string {
  return `<div style="font-family:${headFont(theme)};font-size:19px;font-weight:bold;padding-bottom:4px;margin-bottom:10px;${theme.headingStyle}">${title}</div>`;
}

function runsTable(theme: PageEmailTheme, runs: ConfirmationEmailRunRow[]): string {
  const head = ['Trial', 'Day', 'Class', 'Judge', 'Armband']
    .map(
      (label, i) =>
        `<th ${label === 'Judge' ? 'class="mk-wide"' : ''} align="${i === 4 ? 'right' : 'left'}" style="padding:0 4px 4px 0;font-family:${BODY_FONT};font-size:12px;border-bottom:2px solid ${theme.bar};">${label}</th>`
    )
    .join('');
  const cell = `padding:9px 4px 9px 0;border-bottom:1px solid ${theme.rule};font-family:${BODY_FONT};font-size:14px;vertical-align:top;`;
  const rows = runs
    .map(
      r => `<tr>
  <td style="${cell}font-family:${headFont(theme)};font-size:17px;font-weight:bold;color:${theme.accent};">${esc(r.numeral)}</td>
  <td style="${cell}">${esc(r.dayLabel)}</td>
  <td style="${cell}font-weight:bold;">${esc(r.classLabel)}<div class="mk-narrow" style="display:none;mso-hide:all;font-weight:normal;">Judge: ${esc(r.judgeName)}</div></td>
  <td class="mk-wide" style="${cell}">${esc(r.judgeName)}</td>
  <td align="right" style="${cell}font-family:${headFont(theme)};font-size:17px;font-weight:bold;">${r.armband ? esc(r.armband) : '—'}</td>
</tr>`
    )
    .join('');
  return `<table width="100%" cellpadding="0" cellspacing="0" border="0"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

function dogCard(theme: PageEmailTheme, data: ConfirmationEmailBaseData, dogLine: string): string {
  const count = [
    formatRunCountLabel(data.runCount),
    data.receiptNumber && theme.numberBesideTotal
      ? `Confirmation number ${data.receiptNumber}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return emailRow(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${theme.panel};border:${theme.cardBorder};"><tr><td style="padding:14px;">
  ${heading(theme, 'The dog')}
  <div style="font-family:${headFont(theme)};font-size:22px;font-weight:bold;line-height:1.2;">${esc(data.dogName)}</div>
  ${dogLine ? `<div style="font-family:${BODY_FONT};font-size:13px;margin:4px 0 12px;">${esc(dogLine)}</div>` : ''}
  ${runsTable(theme, data.runs)}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="padding-top:10px;font-family:${BODY_FONT};font-size:13px;">${esc(count)}</td>
    <td align="right" style="padding-top:10px;font-family:${headFont(theme)};font-size:22px;font-weight:bold;color:${theme.accent};">${theme.totalPrefix ? `<span style="font-size:13px;color:${theme.ink};">${theme.totalPrefix}</span> ` : ''}${esc(data.totalFeesFormatted)}</td>
  </tr></table>
</td></tr></table>`);
}

function onTheDay(theme: PageEmailTheme, data: ConfirmationEmailBaseData): string {
  const note = renderSecretaryNoteBlock(data.secretaryNote);
  if (!hasOnTheDayDetails(data)) return note ? emailRow(note) : '';
  const cells = [
    ['Doors', data.doorsTime],
    ['First class', data.firstClassTime],
    ['Venue', data.venue],
    ['Parking', data.parkingNotes],
    ['Crating', data.cratingNotes],
    ['Hospitality', data.hospitalityNotes],
  ]
    .filter((pair): pair is [string, string] => !!pair[1])
    .map(
      ([label, value]) =>
        `<td width="50%" valign="top" style="padding:9px 12px 9px 0;border-bottom:1px solid ${theme.rule};font-family:${BODY_FONT};"><div style="font-size:12px;font-weight:bold;color:${theme.accent};">${label}</div><div style="font-size:16px;line-height:1.4;">${escMultiline(value)}</div></td>`
    );
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    rows.push(`<tr>${cells[i]}${cells[i + 1] ?? '<td width="50%"></td>'}</tr>`);
  }
  return emailRow(`${heading(theme, 'On the day')}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.join('')}</table>
  ${renderVenueMapBlock(data.venueMap, data.venue)}${note}`);
}

function withdraw(theme: PageEmailTheme, data: ConfirmationEmailBaseData): string {
  const email = data.secretaryEmail
    ? ` Email <a href="mailto:${esc(data.secretaryEmail)}" style="color:${theme.accent};font-weight:bold;">${esc(data.secretaryEmail)}</a>`
    : '';
  const phone = data.secretaryPhone
    ? `${email ? ' or call' : ' Call'} ${esc(data.secretaryPhone)}`
    : '';
  // The request stands without a contact: entry emails carry the secretary as reply-to instead.
  return emailRow(`${heading(theme, 'If you must withdraw')}
  <div style="font-family:${BODY_FONT};font-size:16px;line-height:1.6;">Please tell the secretary as soon as possible if you cannot attend, so we can release your place.${email}${phone}${email || phone ? '.' : ''}</div>`);
}

export function renderPageMatchedEmail(args: {
  theme: PageEmailTheme;
  data: ConfirmationEmailBaseData;
  /** The style's own rows above the greeting. */
  topRows: string;
  dogLine: string;
  hasArmband: boolean;
  /** Fine print under the club name in the footer, already plain text. */
  footerLines: (string | null | undefined)[];
}): string {
  const { theme, data, topRows, dogLine, hasArmband, footerLines } = args;
  const greeting = emailRow(
    `<div style="font-family:${BODY_FONT};font-size:16px;line-height:1.6;">Hi <b>${esc(data.salutation)}</b>,<br/>Your entry is recorded. Your ${hasArmband ? 'dog, runs and armband number' : 'dog and runs'} are below. Please bring this email to check-in.</div>`
  );
  const cta = data.trialUrl
    ? emailRow(
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="${theme.buttonStyle}padding:15px 28px;"><a href="${esc(data.trialUrl)}" style="font-family:${BODY_FONT};font-size:16px;font-weight:bold;color:inherit;text-decoration:none;">See your entries in My Shows</a></td></tr></table>`
      )
    : '';
  const signoff =
    data.trialChairName || data.trialChairTitle
      ? emailRow(
          `<div style="font-family:${BODY_FONT};font-size:16px;line-height:1.6;">See you on trial day,${data.trialChairName ? `<br/><b style="font-family:${headFont(theme)};font-size:19px;">${esc(data.trialChairName)}</b>` : ''}${data.trialChairTitle ? `<br/><b style="color:${theme.accent};">${esc(data.trialChairTitle)}</b>` : ''}</div>`,
          'padding-top:24px;'
        )
      : '';
  const fine = [...footerLines, ...data.licensingLines]
    .filter((line): line is string => !!line)
    .map(esc)
    .join('<br/>');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(data.showTitle)}</title>
<style>
@media only screen and (max-width:480px) {
  .mk-pad { padding-left:16px !important; padding-right:16px !important; }
  .mk-wide { display:none !important; }
  .mk-narrow { display:block !important; }
}
</style>
</head>
<body style="margin:0;padding:0;background:${theme.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${theme.page};color:${theme.ink};">
<tr><td align="center" style="padding:20px 0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:${theme.paper};">
${topRows}
${greeting}
${dogCard(theme, data, dogLine)}
${onTheDay(theme, data)}
${withdraw(theme, data)}
${cta}
${signoff}
<tr><td style="height:24px;line-height:24px;font-size:0;">&nbsp;</td></tr>
<tr><td class="mk-pad" bgcolor="${theme.footer?.background ?? theme.bar}" style="padding:22px 32px;background:${theme.footer?.background ?? theme.bar};${theme.footer?.style ?? `color:${theme.onBar ?? '#f4efe0'};`}">
  <div style="font-family:${headFont(theme)};font-size:17px;font-weight:bold;">${esc(data.clubName)}</div>
  <div style="font-family:${BODY_FONT};font-size:12px;line-height:1.6;margin-top:6px;">${fine}</div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}
