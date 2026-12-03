import { createContext, useContext, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

import {
  useResultsRowsFromPaperwork,
  type ResultsPaperworkRead,
} from '@/features/results-tab/useResultsTabData';

type ResultsTabData = ReturnType<typeof useResultsRowsFromPaperwork>;

const FocusedClassResultsDataContext = createContext<ResultsTabData | null>(null);

/**
 * The show's results for Show Desk's finished classes (MYK9-2693, plan decision D1), mounted once
 * above Show Desk's class list so picking another class, on a phone or a wide screen, reuses it.
 * It reads no paperwork of its own: the rows are built from Show Desk's paperwork read, so the
 * desk keeps one print-record subscription and one server refresh. Its own print links come back
 * to the desk's path (the Fix link takes the live address itself, in `FocusedClassResults`). It
 * keeps the Results tab's re-read on mount and on every entries-replica notice, so an offline Fix
 * still reaches the scores without a reload.
 */
export function FocusedClassResultsDataProvider({
  showId,
  paperwork,
  children,
}: {
  showId: string;
  /** Show Desk's own paperwork read (`useShowClassPaperwork`). */
  paperwork: ResultsPaperworkRead;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const data = useResultsRowsFromPaperwork(showId, paperwork, pathname);
  return (
    <FocusedClassResultsDataContext.Provider value={data}>
      {children}
    </FocusedClassResultsDataContext.Provider>
  );
}

/** The provider's read. A finished class's results are only ever rendered inside it. */
export function useFocusedClassResultsData(): ResultsTabData {
  const data = useContext(FocusedClassResultsDataContext);
  if (!data) {
    throw new Error('useFocusedClassResultsData needs a FocusedClassResultsDataProvider above it');
  }
  return data;
}
