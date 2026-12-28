import { useEffect, useRef, type RefObject } from 'react';

import { isAnchorHonoured, markAnchorHonoured } from './cockpitAnchorHonoured';

/** Stands in for a class id: what this scroll has honoured is the tick mode itself. */
const TICK_MODE = 'select-classes';

/** Rows and the class panel arrive after the first scroll; past this the page is left alone. */
export const SETTLE_MS = 4000;

const INPUT_EVENTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'] as const;

/**
 * MYK9-3698: a Select classes link into the judge view ("Assign judges to classes") switches the
 * schedule under a page still at its top, where a phone shows none of it. Bring it into view, and
 * again while it is still growing (a short page cannot scroll far enough yet), until the person
 * touches the page. A later remount or the cockpit's own URL writes leave the page where it is.
 */
export function useScrollToClassSelection({
  arrived,
  historyKey,
  ref,
}: {
  /** Tick mode was asked for by the address and its rows are on screen. */
  arrived: boolean;
  historyKey: string;
  ref: RefObject<HTMLElement | null>;
}) {
  // Read through a ref: the cockpit rewrites its own URL, which must not restart the scroll.
  const key = useRef(historyKey);
  useEffect(() => {
    key.current = historyKey;
  }, [historyKey]);

  useEffect(() => {
    const element = ref.current;
    if (!arrived || !element || isAnchorHonoured(key.current, TICK_MODE)) return;
    const scroll = () => element.scrollIntoView?.({ block: 'start' });
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => scroll());
    let timer = 0;
    const release = () => {
      observer?.disconnect();
      window.clearTimeout(timer);
      INPUT_EVENTS.forEach(name => window.removeEventListener(name, settle, true));
    };
    function settle() {
      markAnchorHonoured(key.current, TICK_MODE);
      release();
    }
    scroll();
    observer?.observe(element);
    timer = window.setTimeout(settle, SETTLE_MS);
    INPUT_EVENTS.forEach(name => window.addEventListener(name, settle, true));
    return release;
  }, [arrived, ref]);
}
