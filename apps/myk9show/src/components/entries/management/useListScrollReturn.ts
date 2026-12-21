import { useLayoutEffect, useRef } from 'react';

/**
 * On a phone the form list and the open form take turns on one screen. The list unmounts while a
 * form is open, so the browser forgets where it was; this puts the page back at the same spot when
 * the list returns (MYK9-3247). The jump is instant: the page's smooth scrolling would animate it
 * and let the row's focus pull the page elsewhere. Layout effects, so the listener is gone before
 * the swap clamps the scroll position and overwrites the saved spot.
 */
export function useListScrollReturn(listShown: boolean): () => boolean {
  const savedTop = useRef<number | null>(null);
  const restored = useRef(false);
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
    if (listShown && !wasShown.current && savedTop.current !== null) {
      window.scrollTo({ top: savedTop.current, left: 0, behavior: 'instant' });
      restored.current = true;
    }
    wasShown.current = listShown;
  }, [listShown]);

  // True once, after a return that put the page back; false when no spot was saved (a deep link),
  // so the caller lets its focus bring the row into view.
  return () => {
    const wasRestored = restored.current;
    restored.current = false;
    return wasRestored;
  };
}
