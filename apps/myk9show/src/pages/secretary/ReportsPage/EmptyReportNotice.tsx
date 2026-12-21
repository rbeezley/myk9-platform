import { EMPTY_REPORT_NOTICE_ID, type NothingToPrintReason } from './reportEmptyState';

/** One neutral sentence: which dogs a report leaves off differs by report, and by dog status. */
export const ALL_SET_ASIDE_COPY =
  'None of the dogs in this selection go on this report, so there is nothing to print.';

/** The Dog filter names a dog that has no entry in the chosen trial or class. */
export const DOG_NOT_IN_SELECTION_COPY = 'This dog has no entry in this selection.';

/** The preview's notice when a report has nothing to print; the disabled Print button points at it. */
export function EmptyReportNotice({ reason }: { reason: NothingToPrintReason }) {
  const allSetAside = reason !== 'no-entries';
  return (
    <div
      id={EMPTY_REPORT_NOTICE_ID}
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-1 p-8 text-center text-muted-foreground"
    >
      <p>
        {allSetAside ? 'No dogs to list for this selection' : 'No entries found for this selection'}
      </p>
      <p className="max-w-prose text-sm">
        {allSetAside
          ? reason === 'dog-not-in-selection'
            ? DOG_NOT_IN_SELECTION_COPY
            : ALL_SET_ASIDE_COPY
          : 'Nothing can be printed from this report yet. It fills in once dogs are entered.'}
      </p>
    </div>
  );
}
