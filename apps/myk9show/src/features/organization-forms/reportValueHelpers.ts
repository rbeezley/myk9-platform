import type { ReportProps } from '@/lib/reports/types';
import { formatReportDate } from '@/lib/reports/reportUtils';

export function textOrUndefined(value: string | null | undefined): string | undefined {
  const text = value?.trim();
  return text ? text : undefined;
}

export function formattedTrialDate(props: ReportProps): string | undefined {
  return props.trial?.date ? formatReportDate(props.trial.date) : undefined;
}

/** Never the trial number: a form with no event number yet leaves the box blank (MYK9-3658). */
export function trialEventNumber(props: ReportProps): string | undefined {
  return textOrUndefined(props.trial?.eventNumber);
}
