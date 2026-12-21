/** The report list's search field (ReportPicker). */
export const REPORT_SEARCH_ID = 'reports-search';

/** A control a person can reach: attached, enabled, and not inside a hidden group. */
function isReachable(el: HTMLElement | null): el is HTMLElement {
  if (!el) return false;
  if (el instanceof HTMLButtonElement && el.disabled) return false;
  return !el.closest('.hidden');
}

/**
 * MYK9-3317: back on the list from a report on a phone, focus returns to the row she opened, so
 * the next Tab continues from there and not from the top of the page. When that row is gone (the
 * search no longer lists it, or its group is collapsed) focus goes to the search field instead.
 * `preventScroll` keeps the spot the list was restored to.
 */
export function focusReportListItem(root: HTMLElement | null, reportId: string): void {
  if (!root) return;
  const row = root.querySelector<HTMLElement>(
    `[data-report-id="${CSS.escape(reportId)}"] button[data-report-open]`
  );
  const target = isReachable(row) ? row : root.querySelector<HTMLElement>(`#${REPORT_SEARCH_ID}`);
  target?.focus({ preventScroll: true });
}
