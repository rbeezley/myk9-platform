import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

import { focusReportListItem } from './focusReportListItem';

export interface ReportPane {
  /** Which pane a phone shows. A laptop shows both whatever this says. */
  showing: 'list' | 'report';
  openReport: () => void;
  backToList: () => void;
  /** Laptop: bring the report's title and actions back into view when the page scrolled past them. */
  revealReport: () => void;
}

/**
 * MYK9-3251: one pane at a time on a phone. Picking a report opens its preview and actions;
 * "Change report" returns to the list at the same scroll spot. The list is hidden, not unmounted,
 * so its search text and open groups survive the round trip.
 */
export function useReportPane(
  startOnReport: boolean,
  reportPaneRef: RefObject<HTMLElement | null>,
  /** MYK9-3317: the list's wrapper, and the report open now, so focus can return to its row. */
  list: { ref: RefObject<HTMLElement | null>; reportId: string }
): ReportPane {
  const [showing, setShowing] = useState<'list' | 'report'>(startOnReport ? 'report' : 'list');
  const listScrollY = useRef<number | null>(null);
  const returnFocus = useRef(false);
  const { ref: listRef, reportId } = list;

  const openReport = useCallback(() => {
    if (typeof window !== 'undefined') listScrollY.current = window.scrollY;
    setShowing('report');
  }, []);
  const backToList = useCallback(() => {
    returnFocus.current = true;
    setShowing('list');
  }, []);
  const revealReport = useCallback(() => {
    const pane = reportPaneRef.current;
    if (pane && pane.getBoundingClientRect().top < 0) pane.scrollIntoView?.({ block: 'start' });
  }, [reportPaneRef]);

  useEffect(() => {
    // The report pane opens at its top, where Change report and the title are.
    if (showing === 'report') {
      if (listScrollY.current !== null) reportPaneRef.current?.scrollIntoView?.({ block: 'start' });
      return;
    }
    if (returnFocus.current) {
      returnFocus.current = false;
      focusReportListItem(listRef.current, reportId);
    }
    if (listScrollY.current === null) return;
    const y = listScrollY.current;
    listScrollY.current = null;
    window.scrollTo({ top: y });
    // `reportId` is read only when she goes back, never a reason to run this again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing, reportPaneRef, listRef]);

  return { showing, openReport, backToList, revealReport };
}
