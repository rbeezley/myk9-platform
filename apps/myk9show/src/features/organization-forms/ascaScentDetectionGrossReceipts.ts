import { isEntryAtClosing } from '@/lib/reports/akcReportAccounting';
import { formatReportDate } from '@/lib/reports/reportUtils';
import { trialJudgeNames } from '@/lib/reports/trialJudges';
import type { ReportProps } from '@/lib/reports/types';
import { chunk } from '@/utils/chunkIds';

import type { PdfFormFillValues } from './pdfForm';
import { textOrUndefined } from './reportValueHelpers';
import {
  ASCA_GROSS_RECEIPTS_TRIAL_SLOTS,
  ASCA_SCENT_DETECTION_GROSS_RECEIPTS_FIELDS,
} from './ascaScentDetectionGrossReceiptsFields';

/** ASCA's printed event dues: "$1.00 PER RUN". */
const ASCA_EVENT_DUES_PER_RUN = 1;

type ShowTrial = NonNullable<ReportProps['allTrials']>[number];

/**
 * The runs the club owes dues on: every accepted entry, withdrawn and absent dogs included (the
 * same rows the AKC and UKC fee counts bill, MYK9-317 / MYK9-445). A cancelled class never ran.
 */
function countASCADueRuns(props: ReportProps, trialId: string): number {
  const cancelled = new Set(
    (props.allClasses ?? [])
      .filter(cls => (cls.status ?? '').toLowerCase() === 'cancelled')
      .map(cls => cls.id)
  );
  return props.entries.filter(
    entry =>
      entry.trialId === trialId && !cancelled.has(entry.classId ?? '') && isEntryAtClosing(entry)
  ).length;
}

/** One form covers the whole event, so these props are show-wide. */
function ascaTrials(props: ReportProps): ShowTrial[] {
  return (props.allTrials ?? []).filter(trial => trial.registryId === 'ASCA');
}

/** A show with more than eight trials continues on a second form. */
export function ascaGrossReceiptsCopies(props: ReportProps): ReportProps[] {
  const trials = ascaTrials(props);
  const size = ASCA_GROSS_RECEIPTS_TRIAL_SLOTS.length;
  if (trials.length <= size) return [props];
  return chunk(trials, size).map(allTrials => ({ ...props, allTrials }));
}

export function buildASCAScentDetectionGrossReceiptsValues(props: ReportProps): PdfFormFillValues {
  const fields = ASCA_SCENT_DETECTION_GROSS_RECEIPTS_FIELDS;
  const text: NonNullable<PdfFormFillValues['text']> = {};

  const clubName = textOrUndefined(props.clubName);
  if (clubName) text[fields.clubName] = clubName;
  const eventDates = textOrUndefined(props.showDates);
  if (eventDates) text[fields.eventDates] = eventDates;
  const location = textOrUndefined(props.showLocation);
  if (location) text[fields.eventLocation] = location;

  let totalRuns = 0;
  ascaTrials(props)
    .slice(0, ASCA_GROSS_RECEIPTS_TRIAL_SLOTS.length)
    .forEach((trial, index) => {
      const slot = ASCA_GROSS_RECEIPTS_TRIAL_SLOTS[index]!;
      const runs = countASCADueRuns(props, trial.id);
      totalRuns += runs;
      text[slot.runs] = runs;
      text[slot.dues] = formatDues(runs);
      if (trial.date) text[slot.date] = formatReportDate(trial.date);
      const time = textOrUndefined(trial.actualStartTime ?? trial.plannedStartTime);
      if (time) text[slot.time] = time;
      const judges = trialJudgeNames({
        ...props,
        trial: { ...trial, judgeName: trial.judgeName ?? '' },
        allClasses: (props.allClasses ?? []).filter(cls => cls.trialId === trial.id),
      });
      if (judges[0]) text[slot.judge] = judges[0];
      if (judges.length > 1) text[slot.secondJudge] = judges.slice(1).join(', ');
      // Never the trial number: a trial with no sanction number leaves the box blank.
      const sanction = textOrUndefined(trial.eventNumber);
      if (sanction) text[slot.sanction] = sanction;
    });
  text[fields.totalDues] = formatDues(totalRuns);

  return { text };
}

function formatDues(runs: number): string {
  return `$${(runs * ASCA_EVENT_DUES_PER_RUN).toFixed(2)}`;
}
