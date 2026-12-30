export interface ShowWorkbenchClassSummary {
  id: string;
  name: string;
  element: string;
  level: string;
  section: string;
  judgeName: string;
  /** The confirmed judge's `people.id`; groups a judge's day for the sign-off (MYK9-1030). */
  judgeId?: string | undefined;
  /** MYK9-1030: when the judge's sign-off was recorded for this class. */
  judgeSignedOffAt?: string | null | undefined;
  resultsVerifiedAt?: string | null | undefined;
  /** `classes.scores_on_paper` (MYK9-1969): true = paper, false = phone, null = follows the show. */
  scoresOnPaper?: boolean | null | undefined;
  trialId: string;
  time: string;
  revisedExpectedStart?: string | null;
  actualStartTime?: string | undefined;
  actualFinishTime?: string | undefined;
  displayOrder?: number | undefined;
  status: string;
  /**
   * `null` means the entries read did not succeed, so the count is UNKNOWN.
   * Consumers must not treat it as zero: on the Show Desk these counts drive
   * the scored-progress line, the pending-attention chips and the
   * mark-complete guard, and a zero stands in for "nothing outstanding".
   */
  entryCount: number | null;
  scoredCount: number | null;
  /** Rows on the run list, pending included; Run order hides below 2. */
  runListCount?: number | null;
  trialDate: string;
  timezone?: string | null;
  trialNumber: string;
  trialName: string;
}
