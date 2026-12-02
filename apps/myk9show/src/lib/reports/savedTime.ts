/**
 * A time prints only when one was saved. 0 and null both mean none (an NQ, absent or excused run
 * is stored without a time), the same rule the judge's record uses (`toEntryRow.timeLabel` in
 * `features/results-tab/buildResultsClassRows`). Shared by both printed results sheets.
 */
export const savedTimeText = (
  seconds: number | null | undefined,
  format: (seconds: number) => string
): string => (seconds ? format(seconds) : '');
