import { useLayoutEffect, useRef } from 'react';

/**
 * On a phone the form list and the open form take turns on one screen. The list unmounts while a
 * form is open, so the browser forgets where it was; this puts the page back at the same spot when
 * the list returns (MYK9-3247). The jump is instant: the page's smooth scrolling would animate it
 * and let the row's focus pull the page elsewhere. Layout effects, so the listener is gone before
 * the swap clamps the scroll position and overwrites the saved spot.
 */
export function useListScrollReturn(listShown: boolean): void {
  const savedTop = useRef(0);
  const wasShown = useRef(listShown);

  useLayoutEffect(() => {
    if (!listShown) return undefined;
    const remember = () => {
      savedTop.current = window.scrollY;
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [listShown]);

  useLayoutEffect(() => {
    if (listShown && !wasShown.current) {
      window.scrollTo({ top: savedTop.current, left: 0, behavior: 'instant' });
    }
    wasShown.current = listShown;
  }, [listShown]);
}
