/** A single entry shaped for print reports */
export interface PrintReportEntry {
  id: string;
  /** `null` when the entry has no armband; printed as "—", never 0. */
  armband: number | null;
  runOrder: number | null;
  callName: string;
  breed: string;
  handlerName: string;
  isScored: boolean;
  resultText: string | null; // 'Q' | 'NQ' | 'Absent' | 'Excused' | 'Withdrawn'
  placement: number | null; // 1-N for qualified; 9996+ sentinel codes
  searchTimeSeconds: number | null;
  faultCount: number | null;
}

/** Class metadata shaped for print headers */
export interface PrintClassInfo {
  className: string;
  element: string | null;
  level: string | null;
  section: string | null;
  judgeName: string | null;
  trialDate: string; // ISO date string
  /** trials.name — the display label (MYK9-704). */
  trialName: string | null;
  trialNumber: string;
  showName: string;
  timeLimitSeconds: number | null;
  areaCount: number | null;
  /** True once the class is posted and its judge initialled; the sheet then drops "Preliminary". */
  resultsFinal: boolean;
}
