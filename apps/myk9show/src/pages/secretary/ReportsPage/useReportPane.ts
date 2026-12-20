import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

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
  reportPaneRef: RefObject<HTMLElement | null>
): ReportPane {
  const [showing, setShowing] = useState<'list' | 'report'>(startOnReport ? 'report' : 'list');
  const listScrollY = useRef<number | null>(null);

  const openReport = useCallback(() => {
    if (typeof window !== 'undefined') listScrollY.current = window.scrollY;
    setShowing('report');
  }, []);
  const backToList = useCallback(() => setShowing('list'), []);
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
    if (listScrollY.current === null) return;
    const y = listScrollY.current;
    listScrollY.current = null;
    window.scrollTo({ top: y });
  }, [showing, reportPaneRef]);

  return { showing, openReport, backToList, revealReport };
}
