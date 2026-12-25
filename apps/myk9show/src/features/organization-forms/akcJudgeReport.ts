import type { ReportProps } from '@/lib/reports/types';
import type { PdfFormFillValues } from './pdfForm';
import { AKC_JUDGE_REPORT_FIELDS } from './akcJudgeReportFields';
import { formattedTrialDate, textOrUndefined } from './reportValueHelpers';

export function buildAKCJudgeReportValues(props: ReportProps): PdfFormFillValues {
  const text: NonNullable<PdfFormFillValues['text']> = {};

  // The AKC event number only, as on the printed page: the trial number is not what AKC assigned.
  const eventNumber = textOrUndefined(props.trial?.eventNumber);
  if (eventNumber) text[AKC_JUDGE_REPORT_FIELDS.eventNumbers] = eventNumber;

  const eventDate = formattedTrialDate(props);
  if (eventDate) text[AKC_JUDGE_REPORT_FIELDS.eventDates] = eventDate;

  const clubName = textOrUndefined(props.clubName);
  if (clubName) text[AKC_JUDGE_REPORT_FIELDS.clubName] = clubName;

  const judgeName = textOrUndefined(props.trial?.judgeName);
  if (judgeName) text[AKC_JUDGE_REPORT_FIELDS.judgeName] = judgeName;

  return {
    radioGroups: {
      // INTENT: myK9Show currently creates AKC Scent Work trial paperwork only.
      // Derive this from event metadata when Match/Test closeout forms are supported.
      [AKC_JUDGE_REPORT_FIELDS.eventType]: 'Trial',
    },
    text,
  };
}
