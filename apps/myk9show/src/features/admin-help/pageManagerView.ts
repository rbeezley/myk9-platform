import { useEffect } from 'react';
import { create } from 'zustand';

interface PageManagerViewState {
  isManager: boolean;
}

const usePageManagerViewStore = create<PageManagerViewState>(() => ({ isManager: false }));

/** Whether the page on screen is showing its manager view (MYK9-2396). */
export const useIsPageManagerView = (): boolean => usePageManagerViewStore(s => s.isManager);

/**
 * Called by the pages whose guide differs for the people running the show (show home, trial,
 * class). They pass the club-scoped manage check they already use to pick their own controls, so
 * AskQ's page-guide link never disagrees with what the page shows. Resets when the page unmounts.
 */
export function usePublishPageManagerView(isManager: boolean): void {
  useEffect(() => {
    usePageManagerViewStore.setState({ isManager });
    return () => usePageManagerViewStore.setState({ isManager: false });
  }, [isManager]);
}
