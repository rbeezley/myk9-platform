import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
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
  useEffect(() => {
    if (!enabled || selectedId || !firstDogId) return;
    navigate(`/dogs/${firstDogId}${filterQuery}`, { replace: true, state: LIST_NAVIGATION_STATE });
  }, [enabled, selectedId, firstDogId, filterQuery, navigate]);
}
