import { createContext, useContext, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

import { useResultsTabData } from '@/features/results-tab/useResultsTabData';

type ResultsTabData = ReturnType<typeof useResultsTabData>;

const FocusedClassResultsDataContext = createContext<ResultsTabData | null>(null);

/**
 * The show's results read for Show Desk's finished classes (MYK9-2693, plan decision D1), mounted
 * once above Show Desk's class list so picking another class, on a phone or a wide screen, reuses
 * it. Its print links come back to the desk's path, not the current query, so a change of focus or
 * filter rebuilds no row (the Fix link takes the live address itself, in `FocusedClassResults`).
 * It keeps the Results tab's re-read on mount and on every entries-replica notice, so an offline
 * Fix still reaches the scores without a reload.
 */
export function FocusedClassResultsDataProvider({
  showId,
  children,
}: {
  showId: string;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const data = useResultsTabData(showId, { returnTo: pathname });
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
