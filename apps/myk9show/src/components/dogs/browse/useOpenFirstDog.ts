import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { LIST_NAVIGATION_STATE } from '@/components/layout/listNavigation';

/**
 * Beside the list a populated roster starts with a dog open: arriving on `/dogs` with none
 * requested opens the first one, so the right pane is never a blank prompt on arrival.
 *
 * Once per visit, never again. The list stays mounted while the viewer closes a dog, searches,
 * switches a view tab, uses the breadcrumb or cancels Add Dog; each of those can leave the bare
 * list route, and none of them may reopen a dog. A dog the URL already names, or the Add Dog panel
 * being open on arrival, counts as the arrival: the first dog is not opened afterwards.
 */
export function useOpenFirstDog({
  enabled,
  hold,
  selectedId,
  firstDogId,
  filterQuery,
}: {
  /** The split is showing. */
  enabled: boolean;
  /** Something else has the page (the Add Dog panel). */
  hold: boolean;
  selectedId: string | undefined;
  firstDogId: string | undefined;
  /** The list's filters as a query string, kept on the opened dog's route. */
  filterQuery: string;
}) {
  const navigate = useNavigate();
  const arrivalHandled = useRef(false);
  useEffect(() => {
    if (!enabled || arrivalHandled.current) return;
    if (selectedId || hold) {
      arrivalHandled.current = true;
      return;
    }
    if (!firstDogId) return;
    arrivalHandled.current = true;
    navigate(`/dogs/${firstDogId}${filterQuery}`, { replace: true, state: LIST_NAVIGATION_STATE });
  }, [enabled, hold, selectedId, firstDogId, filterQuery, navigate]);
}
