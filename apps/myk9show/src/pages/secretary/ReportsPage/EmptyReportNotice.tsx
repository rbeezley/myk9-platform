import { EMPTY_REPORT_NOTICE_ID, type NothingToPrintReason } from './reportEmptyState';

/** The preview's notice when a report has nothing to print; the disabled Print button points at it. */
export function EmptyReportNotice({ reason }: { reason: NothingToPrintReason }) {
  const allSetAside = reason === 'all-set-aside';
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
          ? 'Every dog in this selection is withdrawn or pulled, so there is nothing to print.'
          : 'Nothing can be printed from this report yet. It fills in once dogs are entered.'}
      </p>
    </div>
  );
}
