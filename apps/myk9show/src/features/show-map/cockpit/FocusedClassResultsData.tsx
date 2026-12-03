import { createContext, useContext, type ReactNode } from 'react';

import { useResultsTabData } from '@/features/results-tab/useResultsTabData';

type ResultsTabData = ReturnType<typeof useResultsTabData>;

const FocusedClassResultsDataContext = createContext<ResultsTabData | null>(null);

/**
 * The show's results read for Show Desk's finished classes (MYK9-2693), held ABOVE the per-class
 * checklist so picking another finished class reuses it. Mounted per class, `useResultsTabData`
 * would re-sync the show's print records and rebuild every class's row on every pick. It keeps
 * the Results tab's re-read on mount and on every entries-replica notice, so an offline Fix still
 * reaches the scores without a reload.
 */
export function FocusedClassResultsDataProvider({
  showId,
  children,
}: {
  showId: string;
  children: ReactNode;
}) {
  const data = useResultsTabData(showId);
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
