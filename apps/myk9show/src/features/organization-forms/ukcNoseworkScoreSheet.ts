/**
 * MYK9-3829: UKC's Judge's Trial Score Sheet, one page per dog still to run in each class, with
 * the header and the dog drawn on. Everything the judge records during the run stays blank.
 */
import { isRunnableEntry } from '@/features/_shared/entryAccounting';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';

import { drawFormPages, type Mark } from './drawnForm';
import {
  armbandText,
  classJudge,
  dogName,
  isOnUKCForm,
  tick,
  ukcTrialOfDay,
  ukcClassLists,
  ukcElement,
  ukcLevel,
  ukcSection,
  type Box,
  type UKCElement,
  type UKCLevel,
} from './ukcNoseworkFormCommon';

const CLASS_BOX: Box = [36.5, 196];
const ELEMENT_BOX: Box = [220.5, 196];
const HD_BOX: Box = [404.5, 196];
const CLASS_SECTIONS: Record<'A' | 'B', Box> = { A: [73.6, 211], B: [94.4, 211] };
const HD_SECTIONS: Record<'A' | 'B', Box> = { A: [439.4, 211], B: [462.4, 211] };
const ELEMENTS: Partial<Record<UKCElement, Box>> = {
  container: [220.5, 211],
  interior: [220.5, 226],
  vehicle: [220.5, 241],
  exterior: [220.5, 256],
};
const CLASS_LEVELS: Partial<Record<UKCLevel, Box>> = {
  novice: [36.5, 226],
  advanced: [36.5, 241],
  superior: [36.5, 256],
  master: [36.5, 271],
  elite: [36.5, 286],
};
const HD_LEVELS: Partial<Record<UKCLevel, Box>> = {
  novice: [404.5, 226],
  advanced: [404.5, 241],
  excellent: [404.5, 256],
  master: [404.5, 271],
  elite: [404.5, 286],
};

function classBoxes(entry: ReportEntry): Box[] {
  const element = ukcElement(entry);
  if (!element) return [];
  const level = ukcLevel(entry);
  const section = ukcSection(entry);
  const boxes =
    element === 'hd'
      ? [HD_BOX, level && HD_LEVELS[level], section && HD_SECTIONS[section]]
      : [
          CLASS_BOX,
          level && CLASS_LEVELS[level],
          section && CLASS_SECTIONS[section],
          ELEMENT_BOX,
          ELEMENTS[element],
        ];
  return boxes.filter((box): box is Box => Boolean(box));
}

/** The date form's three blanks: month, day, two-digit year. */
function dateMarks(date: string | undefined): Mark[] {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? '') ?? [];
  if (!year || !month || !day) return [];
  return [
    { text: month, span: [55, 69], baseline: 119 },
    { text: day, span: [70, 84], baseline: 119 },
    { text: year.slice(2), span: [86, 109], baseline: 119 },
  ];
}

// "Master/Elite Final Response": its own line, then the space beside the note under it.
const ALERT_LINE: Mark['span'] = [148, 576];
const ALERT_SECOND_LINE: NonNullable<Mark['overflow']> = { span: [220, 576], baseline: 167 };

/** MYK9-3849: the dog's alert, which UKC requires on a Master or Elite sheet. */
function alertMarks(entry: ReportEntry): Mark[] {
  const level = ukcLevel(entry);
  const text = entry.alertBehavior?.replace(/\s+/g, ' ').trim();
  if (!text || (level !== 'master' && level !== 'elite')) return [];
  return [{ text, span: ALERT_LINE, baseline: 155, overflow: ALERT_SECOND_LINE }];
}

function entryMarks(props: ReportProps, entry: ReportEntry): Mark[] {
  const seconds = props.allClasses?.find(c => c.id === entry.classId)?.timeLimitSeconds;
  return [
    { text: armbandText(entry), span: [309, 438], baseline: 119 },
    {
      text: seconds ? String(Number((seconds / 60).toFixed(2))) : '',
      span: [482, 552],
      baseline: 119,
    },
    { text: dogName(entry), span: [87, 323], baseline: 137 },
    { text: entry.registrationNumber ?? '', span: [405, 476], baseline: 137 },
    { text: entry.breed, span: [505, 576], baseline: 137 },
    ...alertMarks(entry),
    ...classBoxes(entry).map(tick),
  ];
}

function sheetMarks(props: ReportProps, entry?: ReportEntry): Mark[] {
  const judge = classJudge(props, entry?.classId);
  return [
    { text: props.clubName ?? '', span: [77, 452], baseline: 101 },
    { text: props.ukcTrialReportContext?.clubNumber ?? '', span: [491, 576], baseline: 101 },
    ...dateMarks(props.trial?.date),
    { text: String(ukcTrialOfDay(props) ?? ''), span: [136, 218], baseline: 119 },
    { text: judge.name, span: [64, 402], baseline: 712 },
    { text: judge.number, span: [446, 563], baseline: 712 },
    ...(entry ? entryMarks(props, entry) : []),
  ];
}

export function buildUKCNoseworkScoreSheetPdf(
  templateBytes: Uint8Array,
  props: ReportProps
): Promise<Uint8Array> {
  const entries = ukcClassLists(
    props.entries.filter(
      entry =>
        isOnUKCForm(entry) &&
        isRunnableEntry({
          entryStatus: entry.entryStatus,
          checkInStatus: entry.checkInStatus ?? undefined,
          isScored: entry.isScored,
          resultStatus: entry.resultText ?? undefined,
        })
    )
  ).flat();
  // Nobody left to run: one blank sheet under the trial's heading.
  return drawFormPages(
    templateBytes,
    entries.length > 0 ? entries.map(entry => sheetMarks(props, entry)) : [sheetMarks(props)]
  );
}
