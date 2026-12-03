import { FOREIGN_REPORT_NOTICE_ID } from './reportScopedRegistries';

/**
 * Shown instead of a blank frame when a per-trial report has no trial to print (MYK9-2717).
 */
export function NoTrialsNotice({ reportName }: { reportName: string }) {
  return (
    <div
      id={FOREIGN_REPORT_NOTICE_ID}
      role="status"
      aria-live="polite"
      className="flex items-center justify-center p-8 text-center text-muted-foreground"
    >
      This show has no trials yet, so there is no {reportName} to print.
    </div>
  );
}
