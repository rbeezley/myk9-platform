/**
 * MYK9-3683: ASCA's Trial Report and Trial Roster have no AcroForm fields, so the values are
 * drawn onto the official pages at the cell positions of the 7/6/2023 templates. A longer list
 * repeats the whole page. Signature and office-use boxes stay blank.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

import {
  isListedOnReport,
  isQualifyingReportEntry,
  reportEntryOutcome,
} from '@/lib/reports/akcReportAccounting';
import {
  ASCA_HIT_ELEMENTS,
  buildAscaHighInTrial,
  isLevelC,
  levelRank,
} from '@/lib/reports/ascaHighInTrial';
import { formatReportTime } from '@/lib/reports/reportUtils';
import { trialJudgeNames } from '@/lib/reports/trialJudges';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import { chunk } from '@/utils/chunkIds';

import { formattedTrialDate, textOrUndefined } from './reportValueHelpers';
import { toWinAnsiSafeText } from './winAnsiText';

/** A cell's left and right edges, in PDF points from the left of the page. */
type Span = readonly [left: number, right: number];

/** One value to draw: its cell and baseline (measured from the TOP of the page). */
interface Mark {
  text: string;
  span: Span;
  baseline: number;
}

const PAGE_HEIGHT = 612;

const REPORT = {
  rows: [231, 251, 271, 292, 312, 333, 353, 374, 394, 415, 435, 455, 476, 496, 517, 537],
  columns: {
    armband: [43, 97],
    registration: [97, 171],
    registeredName: [171, 413],
    level: [413, 480],
    levelC: [480, 495],
    element: [495, 573],
    place: [573, 595],
    handler: [595, 731],
    junior: [731, 752],
  },
  hit: {
    Novice: [135, 205],
    Open: [235, 314],
    Advanced: [370, 438],
    Excellent: [496, 593],
  },
} as const;

const ROSTER = {
  rows: [
    104, 121, 139, 156, 173, 191, 208, 226, 243, 261, 278, 295, 313, 330, 348, 365, 383, 400, 418,
    435, 452, 470, 487, 505,
  ],
  columns: {
    armband: [18, 54],
    registration: [54, 133],
    callName: [133, 222],
    breed: [222, 310],
    level: [310, 376],
    levelC: [376, 403],
    element: [403, 469],
    trialNumber: [469, 510],
    handler: [533, 613],
    hides: [613, 647],
    faults: [680, 711],
    time: [711, 754],
    result: [754, 792],
  },
} as const;

const elementRank = (element: string | undefined): number => {
  const index = (ASCA_HIT_ELEMENTS as readonly string[]).indexOf(element ?? '');
  return index === -1 ? ASCA_HIT_ELEMENTS.length : index;
};

const inLevelC = (entry: ReportEntry) => isLevelC(entry.classSection);

function byClassThen(tiebreak: (a: ReportEntry, b: ReportEntry) => number) {
  return (a: ReportEntry, b: ReportEntry) =>
    levelRank(a.classLevel ?? '') - levelRank(b.classLevel ?? '') ||
    elementRank(a.classElement) - elementRank(b.classElement) ||
    Number(inLevelC(a)) - Number(inLevelC(b)) ||
    tiebreak(a, b);
}

/**
 * Withdrawn, scratched, pulled or absent: whatever score the row still holds is not a run.
 * The qualifying list, the Roster's score columns and High in Trial all answer to this.
 */
function didNotRun(entry: ReportEntry): boolean {
  const outcome = reportEntryOutcome(entry);
  return outcome === 'withdrawn' || outcome === 'absent';
}

const armbandText = (entry: ReportEntry) => (entry.armband == null ? '' : String(entry.armband));

/** Every qualifying run, one row each. */
function ascaTrialReportRows(props: ReportProps): ReportEntry[] {
  return props.entries
    .filter(entry => isListedOnReport(entry) && isQualifyingReportEntry(entry))
    .sort(
      byClassThen(
        (a, b) =>
          (a.finalPlacement || Number.MAX_SAFE_INTEGER) -
            (b.finalPlacement || Number.MAX_SAFE_INTEGER) ||
          armbandText(a).localeCompare(armbandText(b), undefined, { numeric: true })
      )
    );
}

/** Every accepted run of the trial, absent and withdrawn included, in class then running order. */
function ascaTrialRosterRows(props: ReportProps): ReportEntry[] {
  return props.entries
    .filter(isListedOnReport)
    .sort(byClassThen((a, b) => (a.runOrder ?? 0) - (b.runOrder ?? 0)));
}

/** HIT winner per level, only once the standing is settled (a coin flip is the club's call). */
function hitMarks(props: ReportProps): Mark[] {
  const model = buildAscaHighInTrial({
    // A scored row that did not run keeps its place in the level, with no result.
    entries: props.entries.map(entry =>
      entry.isScored && didNotRun(entry) ? { ...entry, resultText: null } : entry
    ),
    classes: props.allClasses ?? [],
  });
  return model.levels.flatMap(level => {
    const span = REPORT.hit[level.level as keyof typeof REPORT.hit];
    const winner = level.teams[0];
    if (!span || !winner || !level.isFinal || level.needsCoinFlip) return [];
    return [{ text: `${winner.armband ?? ''} ${winner.callName}`.trim(), span, baseline: 197 }];
  });
}

function reportHeader(props: ReportProps): Mark[] {
  return [
    { text: props.clubName ?? '', span: [97, 268], baseline: 151 },
    { text: props.officials?.secretary?.name ?? '', span: [413, 595], baseline: 151 },
    { text: formattedTrialDate(props) ?? '', span: [645, 752], baseline: 151 },
    { text: textOrUndefined(props.showLocation) ?? '', span: [97, 268], baseline: 175 },
    { text: trialJudgeNames(props).join(', '), span: [413, 595], baseline: 175 },
    {
      text: props.trial?.trialNumber ?? '',
      span: [645, 752],
      baseline: 175,
    },
    ...hitMarks(props),
  ];
}

function rosterHeader(props: ReportProps): Mark[] {
  return [
    { text: formattedTrialDate(props) ?? '', span: [54, 133], baseline: 49 },
    { text: props.clubName ?? '', span: [222, 376], baseline: 49 },
    { text: textOrUndefined(props.showLocation) ?? '', span: [510, 680], baseline: 49 },
    { text: trialJudgeNames(props).join(', '), span: [54, 310], baseline: 72 },
    { text: props.officials?.secretary?.name ?? '', span: [403, 680], baseline: 72 },
  ];
}

function rowMarks<K extends string>(
  columns: Record<K, Span>,
  values: Partial<Record<K, string>>,
  baseline: number
): Mark[] {
  return (Object.keys(values) as K[]).map(key => ({
    text: values[key] ?? '',
    span: columns[key],
    baseline,
  }));
}

/** Rows per page; an empty list still prints one page with its header. */
function pages<T>(rows: T[], size: number): T[][] {
  return rows.length > 0 ? chunk(rows, size) : [[]];
}
function ascaTrialReportPages(props: ReportProps): Mark[][] {
  const size = REPORT.rows.length - 1;
  const header = reportHeader(props);
  return pages(ascaTrialReportRows(props), size).map(rows => [
    ...header,
    ...rows.flatMap((entry, i) =>
      rowMarks(
        REPORT.columns,
        {
          armband: armbandText(entry),
          registration: entry.registrationNumber ?? '',
          registeredName: entry.registeredName ?? '',
          level: entry.classLevel ?? '',
          levelC: inLevelC(entry) ? 'X' : '',
          element: entry.classElement ?? '',
          place: entry.finalPlacement ? String(entry.finalPlacement) : '',
          handler: entry.handler,
          junior: entry.handlerIsJunior ? 'X' : '',
        },
        REPORT.rows[i + 1]! - 6
      )
    ),
  ]);
}

const RESULT_CODES: Record<ReturnType<typeof reportEntryOutcome>, string> = {
  placed: 'Q',
  qualified: 'Q',
  'not-qualified': 'NQ',
  excused: 'Ex',
  absent: 'ABS',
  disqualified: 'DQ',
  withdrawn: 'WD',
  unscored: '',
  excluded: '',
};

function ascaTrialRosterPages(props: ReportProps): Mark[][] {
  const hidesByClass = new Map((props.allClasses ?? []).map(c => [c.id, c.hides]));
  const size = ROSTER.rows.length - 1;
  // The form's Finds column stays blank: the ASCA scoresheet records no finds (MYK9-1767).
  const header = rosterHeader(props);
  return pages(ascaTrialRosterRows(props), size).map(rows => [
    ...header,
    ...rows.flatMap((entry, i) => {
      const hides = entry.classId ? hidesByClass.get(entry.classId) : null;
      const scored = entry.isScored && !didNotRun(entry);
      return rowMarks(
        ROSTER.columns,
        {
          armband: armbandText(entry),
          registration: entry.registrationNumber ?? '',
          callName: entry.callName,
          breed: entry.breed,
          level: entry.classLevel ?? '',
          levelC: inLevelC(entry) ? 'X' : '',
          element: entry.classElement ?? '',
          trialNumber: props.trial?.trialNumber ?? '',
          handler: entry.handler,
          hides: hides ? String(hides) : '',
          faults: scored && entry.totalFaults != null ? String(entry.totalFaults) : '',
          time: scored && entry.searchTimeSeconds ? formatReportTime(entry.searchTimeSeconds) : '',
          result: RESULT_CODES[reportEntryOutcome(entry)],
        },
        ROSTER.rows[i + 1]! - 5
      );
    }),
  ]);
}

async function drawMark(page: PDFPage, font: PDFFont, mark: Mark): Promise<void> {
  let text = (await toWinAnsiSafeText(mark.text)).trim();
  if (!text) return;

  const [left, right] = mark.span;
  const width = right - left - 4;
  let size = 9;
  while (size > 5 && font.widthOfTextAtSize(text, size) > width) size -= 0.5;
  while (text.length > 1 && font.widthOfTextAtSize(text, size) > width) text = text.slice(0, -1);

  // Ticks sit in the middle of their box; everything else starts at the cell's left edge.
  const x =
    text === 'X' ? left + (right - left - font.widthOfTextAtSize(text, size)) / 2 : left + 2;
  page.drawText(text, { x, y: PAGE_HEIGHT - mark.baseline, size, font, color: rgb(0, 0, 0) });
}

async function drawPages(templateBytes: Uint8Array, marks: Mark[][]): Promise<Uint8Array> {
  const source = await PDFDocument.load(templateBytes);
  const output = await PDFDocument.create();
  const font = await output.embedFont(StandardFonts.Helvetica);

  for (const pageMarks of marks) {
    const [page] = await output.copyPages(source, [0]);
    if (!page) throw new Error('Unable to load the ASCA form template page.');
    output.addPage(page);
    for (const mark of pageMarks) await drawMark(page, font, mark);
  }

  return output.save();
}

export function buildASCAScentDetectionTrialReportPdf(
  templateBytes: Uint8Array,
  props: ReportProps
): Promise<Uint8Array> {
  return drawPages(templateBytes, ascaTrialReportPages(props));
}

export function buildASCAScentDetectionTrialRosterPdf(
  templateBytes: Uint8Array,
  props: ReportProps
): Promise<Uint8Array> {
  return drawPages(templateBytes, ascaTrialRosterPages(props));
}
