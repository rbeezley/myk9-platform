import { escapeHtml } from '@/utils/escapeHtml';
import type { AccessCodeRpcRow } from './accessCodeRows';

/**
 * The one-page sheet of a show's judge and staff codes (MYK9-3681). The exhibitor code is left
 * off: it has its own slip (printShowAccessSlip).
 */
export interface ShowCodeSheet {
  showName: string;
  showDates: string;
  rows: AccessCodeRpcRow[];
  printedAt: Date;
  printedBy: string;
}

const STAFF = [
  { role: 'admin', label: 'Admin (secretary)', opens: 'Every class, full control' },
  { role: 'steward', label: 'Steward', opens: 'Every class, check-in and run order' },
] as const;

const NO_SAVED_CODE = 'No saved code';

// Above this many judges the rows tighten so the sheet stays on one page (Letter or A4).
const ROOMY_JUDGE_LIMIT = 6;
const COMPACT_CSS =
  'body{font-size:13px}.private{margin:12px 0 10px;padding:8px 12px}table{margin-top:10px}td{padding:4px 8px 4px 0}td.c{font-size:17px}td.w{font-size:12px}.foot{margin-top:14px}';

function tableRow(label: string, opens: string, code: string | undefined): string {
  const codeCell = code
    ? `<td class="c">${escapeHtml(code)}</td>`
    : `<td class="w r">${NO_SAVED_CODE}</td>`;
  return `<tr><td class="n">${escapeHtml(label)}</td><td class="w">${escapeHtml(opens)}</td>${codeCell}</tr>`;
}

export function buildShowCodeSheetHtml({
  showName,
  showDates,
  rows,
  printedAt,
  printedBy,
}: ShowCodeSheet): string {
  // A judge whose code cannot be shown stays on the sheet, so nobody is silently missing.
  const judges = rows
    .filter(row => row.role === 'judge')
    .map(row =>
      tableRow(
        row.judge_display_name?.trim() || 'Judge',
        'Their own classes only',
        row.passcode ?? undefined
      )
    );
  const staff = STAFF.map(({ role, label, opens }) =>
    tableRow(label, opens, rows.find(row => row.role === role)?.passcode ?? undefined)
  );
  const printed = printedAt.toLocaleString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const by = printedBy ? ` by ${escapeHtml(printedBy)}` : '';
  const dates = showDates ? ` &middot; ${escapeHtml(showDates)}` : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Access codes: ${escapeHtml(showName)}</title>
  <style>
    @page{margin:16mm}
    body{font-family:sans-serif;color:#111;margin:0;padding:24px}
    h1{font-size:26px;margin:0}
    .meta{color:#444;margin:6px 0 0}
    .private{border:2px solid #111;border-radius:6px;padding:12px 16px;margin:22px 0 16px}
    .private strong{display:block}
    p.how{margin:0 0 6px}
    table{width:100%;border-collapse:collapse;margin-top:20px}
    caption{text-align:left;font-size:17px;font-weight:bold;padding-bottom:6px;border-bottom:2px solid #111}
    tr{break-inside:avoid}
    td{border-bottom:1px solid #c9c9c9;padding:12px 8px 12px 0}
    td.n{width:40%;font-weight:bold}
    td.w{color:#444;font-size:14px}
    td.r{text-align:right}
    td.c{text-align:right;font-family:monospace;font-size:24px;font-weight:bold;letter-spacing:4px}
    .foot{margin-top:40px;border-top:1px solid #111;padding-top:10px;font-size:12px}
    @media print{body{padding:0}}
    ${judges.length > ROOMY_JUDGE_LIMIT ? COMPACT_CSS : ''}
  </style>
</head>
<body>
  <h1>${escapeHtml(showName)}</h1>
  <p class="meta">Ringside access codes${dates}</p>
  <div class="private"><strong>Keep this sheet private.</strong>Anyone with one of these codes can open this show at ringside. Give each person only their own code.</div>
  <p class="how">On a phone or tablet, go to <b>myk9show.com/at-show</b> and type the code.</p>
  <p class="how">If the app asks you to sign out first, sign out and use the code.</p>
  <table><caption>Judges</caption>${judges.join('') || '<tr><td>No judge codes yet.</td></tr>'}</table>
  <table><caption>Staff</caption>${staff.join('')}</table>
  <div class="foot">Printed ${escapeHtml(printed)}${by}. If a code is replaced after this time, this sheet is out of date: print a new one and destroy this one.</div>
</body>
</html>`;
}
