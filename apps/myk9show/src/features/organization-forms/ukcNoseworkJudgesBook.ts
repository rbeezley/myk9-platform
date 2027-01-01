/**
 * MYK9-3829: UKC's two Judge's Book templates have no fillable fields, so the header, the dogs
 * and any recorded results are drawn onto the official page (Rev. 9-22). One page per class
 * division, repeated past 14 dogs. The signature stays blank.
 */
import { reportEntryOutcome } from '@/lib/reports/akcReportAccounting';
import { formatReportTime } from '@/lib/reports/reportUtils';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import { chunk } from '@/utils/chunkIds';

import { drawFormPages, type FormPage, type Mark, type Span } from './drawnForm';
import { formattedTrialDate } from './reportValueHelpers';
import {
  armbandText,
  classJudge,
  dogName,
  isOnUKCForm,
  tick,
  ukcClassLists,
  ukcElement,
  ukcLevel,
  ukcSection,
  ukcTrialOfDay,
  type Box,
  type UKCElement,
  type UKCLevel,
} from './ukcNoseworkFormCommon';

type Line = readonly [left: number, right: number, baseline: number];
type Column =
  'registration' | 'registeredName' | 'breed' | 'armband' | 'fault' | 'time' | 'nq' | 'place';

export type UKCJudgesBookKind = 'element' | 'handler-discrimination';

interface Layout {
  firstRow: number;
  columns: Record<Column, Span>;
  dogsEntered: Line;
  page: Line;
  pageCount: Line;
  club: Line;
  clubId: Line;
  date: Line;
  judge: Line;
  judgeNumber: Line;
  reason: Line;
  trial: readonly [Box, Box];
  elements: Partial<Record<UKCElement, Box>>;
  levels: Partial<Record<UKCLevel, Box>>;
  sections: Record<'A' | 'B', Box>;
}

const ROWS_PER_PAGE = 14;
const ROW_HEIGHT = 22.7;

const LAYOUTS: Record<UKCJudgesBookKind, Layout> = {
  element: {
    firstRow: 178.5,
    columns: {
      registration: [36.5, 129.5],
      registeredName: [129.5, 446.9],
      breed: [446.9, 540.8],
      armband: [540.8, 592.1],
      fault: [603, 610.8],
      time: [621.8, 676.4],
      nq: [676.4, 719.5],
      place: [719.5, 756.2],
    },
    dogsEntered: [579, 650, 79],
    page: [685, 712, 79],
    pageCount: [729, 756, 79],
    club: [169, 579, 95],
    clubId: [631, 752, 95],
    date: [64, 135, 111],
    judge: [261, 640, 111],
    judgeNumber: [685, 754, 111],
    reason: [396, 742, 517],
    trial: [
      [183.5, 105.7],
      [213.3, 105.7],
    ],
    elements: {
      container: [162.2, 121.7],
      interior: [227.4, 121.7],
      exterior: [296.1, 121.7],
      vehicle: [363.1, 121.7],
    },
    levels: {
      novice: [120.3, 137.7],
      advanced: [199.9, 137.7],
      superior: [272.6, 137.7],
      master: [336.4, 137.7],
      elite: [385, 137.7],
    },
    sections: { A: [471.3, 121.7], B: [551.8, 121.7] },
  },
  'handler-discrimination': {
    firstRow: 172,
    columns: {
      registration: [36.1, 129.1],
      registeredName: [129.1, 448.9],
      breed: [448.9, 542.8],
      armband: [542.8, 594.1],
      fault: [604.1, 611.9],
      time: [622, 676.6],
      nq: [676.6, 719.2],
      place: [719.2, 755.9],
    },
    dogsEntered: [588, 659, 84],
    page: [688, 715, 84],
    pageCount: [729, 756, 84],
    club: [159, 568, 102],
    clubId: [611, 756, 102],
    date: [59, 130, 119],
    judge: [237, 621, 119],
    judgeNumber: [659, 756, 119],
    reason: [361, 746, 512],
    trial: [
      [170.2, 112.7],
      [196.2, 112.7],
    ],
    elements: {},
    // This form titles its level row "Elements:".
    levels: {
      novice: [122, 129.7],
      advanced: [195.9, 129.7],
      excellent: [258.5, 129.7],
      master: [310.2, 129.7],
      elite: [350.4, 129.7],
    },
    sections: { A: [398.8, 129.7], B: [477.7, 129.7] },
  },
};

const NQ_CODES: Partial<Record<ReturnType<typeof reportEntryOutcome>, string>> = {
  'not-qualified': 'NQ',
  excused: 'EX',
  disqualified: 'DQ',
  absent: 'AB',
};

function at([left, right, baseline]: Line, text: string): Mark {
  return { text, span: [left, right], baseline };
}

/**
 * MYK9-3851: the book records what the judge saw, so a scored dog also marked pulled keeps its
 * recorded run here. Reports elsewhere still call it absent.
 */
function bookOutcome(entry: ReportEntry): ReturnType<typeof reportEntryOutcome> {
  const outcome = reportEntryOutcome(entry);
  if (outcome !== 'absent' || !entry.isScored) return outcome;
  const run = reportEntryOutcome({ ...entry, checkInStatus: 'no-status' });
  return run === 'unscored' ? outcome : run;
}

function rowValues(entry: ReportEntry): Record<Column, string> {
  const outcome = bookOutcome(entry);
  const ran = entry.isScored && outcome !== 'absent';
  const placement = entry.finalPlacement ?? 0;
  return {
    registration: entry.registrationNumber ?? '',
    registeredName: dogName(entry),
    breed: entry.breed,
    armband: armbandText(entry),
    fault: ran && (entry.totalFaults ?? 0) > 0 ? 'X' : '',
    time: ran && entry.searchTimeSeconds ? formatReportTime(entry.searchTimeSeconds) : '',
    nq: NQ_CODES[outcome] ?? '',
    // A pulled dog's ribbon is held (MYK9-3790), whatever place a stale copy still carries.
    place:
      outcome === 'placed' && entry.checkInStatus !== 'pulled' && placement >= 1 && placement <= 4
        ? String(placement)
        : '',
  };
}

function rowMarks(layout: Layout, entry: ReportEntry, index: number): Mark[] {
  const baseline = layout.firstRow + index * ROW_HEIGHT + 15;
  const values = rowValues(entry);
  return (Object.keys(layout.columns) as Column[]).map(column => ({
    text: values[column],
    span: layout.columns[column],
    baseline,
  }));
}

/** Characters the reason line holds at the smallest print size, wide letters included. */
const REASON_LINE = 100;
const WRAP_AT = 110;
const LINES_PER_PAGE = 28;

/** "#12 reason" for each excused or disqualified dog; the book must carry every word. */
function reasonsFor(rows: ReportEntry[]): string[] {
  return rows.flatMap(entry => {
    const outcome = bookOutcome(entry);
    const reason = entry.resultReason?.trim();
    return (outcome === 'excused' || outcome === 'disqualified') && reason
      ? [`#${armbandText(entry)} ${reason.replace(/\s+/g, ' ')}`]
      : [];
  });
}

function wrap(text: string): string[] {
  const lines: string[] = [];
  let rest = text;
  while (rest.length > WRAP_AT) {
    const space = rest.lastIndexOf(' ', WRAP_AT);
    const end = space > 0 ? space : WRAP_AT;
    lines.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  return [...lines, rest];
}

/** Plain pages under the book page whose reason line could not hold them. */
function reasonPages(props: ReportProps, first: ReportEntry, reasons: string[]): FormPage[] {
  const heading = [
    "UKC Nosework Judge's Book: reasons for excusal or disqualification",
    [props.clubName, formattedTrialDate(props)].filter(Boolean).join(', '),
    [
      [first.classElement, first.classLevel, first.classSection].filter(Boolean).join(' '),
      classJudge(props, first.classId).name,
    ]
      .filter(Boolean)
      .join(', Judge: '),
  ];
  return chunk(reasons.flatMap(wrap), LINES_PER_PAGE).map(lines => ({
    plain: [...heading, '', ...lines, '', "Judge's signature ______________________________"].map(
      (text, i) => ({ text, span: [36, 756] as const, baseline: 48 + i * 16 })
    ),
  }));
}

function headerMarks(layout: Layout, props: ReportProps, first?: ReportEntry): Mark[] {
  const judge = classJudge(props, first?.classId);
  const trialOfDay = ukcTrialOfDay(props);
  const trialBox = trialOfDay ? layout.trial[trialOfDay - 1] : undefined;
  const element = first && ukcElement(first);
  const level = first && ukcLevel(first);
  const section = first && ukcSection(first);
  const boxes = [
    trialBox,
    element ? layout.elements[element] : undefined,
    level ? layout.levels[level] : undefined,
    section ? layout.sections[section] : undefined,
  ];
  return [
    at(layout.club, props.clubName ?? ''),
    at(layout.clubId, props.ukcTrialReportContext?.clubNumber ?? ''),
    at(layout.date, formattedTrialDate(props) ?? ''),
    at(layout.judge, judge.name),
    at(layout.judgeNumber, judge.number),
    ...boxes.flatMap(box => (box ? [tick(box)] : [])),
  ];
}

function bookPages(props: ReportProps, kind: UKCJudgesBookKind): FormPage[] {
  const layout = LAYOUTS[kind];
  const wantsHd = kind === 'handler-discrimination';
  const lists = ukcClassLists(
    props.entries.filter(
      entry =>
        isOnUKCForm(entry) && ukcElement(entry) !== null && (ukcElement(entry) === 'hd') === wantsHd
    )
  );
  // Nobody entered yet: one blank book under the trial's heading.
  if (lists.length === 0) return [headerMarks(layout, props)];

  return lists.flatMap(list => {
    const pages = chunk(list, ROWS_PER_PAGE);
    return pages.flatMap((rows, pageIndex): FormPage[] => {
      const reasons = reasonsFor(rows);
      const line = reasons.join('; ');
      const fits = line.length <= REASON_LINE;
      const book = [
        ...headerMarks(layout, props, list[0]),
        at(layout.dogsEntered, String(list.length)),
        at(layout.page, String(pageIndex + 1)),
        at(layout.pageCount, String(pages.length)),
        at(layout.reason, fits ? line : 'See the reasons page that follows'),
        ...rows.flatMap((entry, i) => rowMarks(layout, entry, i)),
      ];
      return fits ? [book] : [book, ...reasonPages(props, list[0]!, reasons)];
    });
  });
}

export function buildUKCNoseworkJudgesBookPdf(
  templateBytes: Uint8Array,
  props: ReportProps,
  kind: UKCJudgesBookKind
): Promise<Uint8Array> {
  return drawFormPages(templateBytes, bookPages(props, kind));
}
