import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { LIST_NAVIGATION_STATE } from '@/components/layout/listNavigation';

/**
 * Beside the list a populated roster always has a dog open: with none requested, the first one
 * opens, so the right pane is never a blank prompt. A dog the URL names, the Add Dog panel and a
 * search that matches nothing all leave it alone.
 */
export function useOpenFirstDog({
  enabled,
  selectedId,
  firstDogId,
  filterQuery,
}: {
  /** The split is showing and nothing else (the Add Dog panel) has the page. */
  enabled: boolean;
  selectedId: string | undefined;
  firstDogId: string | undefined;
  /** The list's filters as a query string, kept on the opened dog's route. */
  filterQuery: string;
}) {
  const navigate = useNavigate();
  // The detail pane's Close button lands on the bare list route; that is the viewer's choice.
  const closed = (useLocation().state as { closedDetail?: boolean } | null)?.closedDetail === true;
  useEffect(() => {
    if (!enabled || closed || selectedId || !firstDogId) return;
    navigate(`/dogs/${firstDogId}${filterQuery}`, { replace: true, state: LIST_NAVIGATION_STATE });
  }, [enabled, closed, selectedId, firstDogId, filterQuery, navigate]);
}
