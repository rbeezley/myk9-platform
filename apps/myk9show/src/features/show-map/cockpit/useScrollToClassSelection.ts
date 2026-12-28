import { useEffect, useRef, useState, type RefObject } from 'react';

import { isTickModeScrolled, markTickModeScrolled } from './cockpitAnchorHonoured';

/** Rows and the class panel arrive after the first scroll; past this the page is left alone. */
export const SETTLE_MS = 4000;

const INPUT_EVENTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'] as const;

/**
 * MYK9-3698: a Select classes link into the judge view ("Assign judges to classes") switches the
 * schedule under a page still at its top, where a phone shows none of it. Bring it into view, and
 * again while it is still growing (a short page cannot scroll far enough yet), until the person
 * touches the page, even before the rows are there. An address that names a class keeps the
 * cockpit's own scroll to that row. A later remount leaves the page where it is.
 */
export function useScrollToClassSelection({
  linked,
  ready,
  namesClass,
  historyKey,
  ref,
}: {
  /** The address asks for tick mode in the judge view. */
  linked: boolean;
  /** Its rows are on screen. */
  ready: boolean;
  /** The address names a class or trial to land on. */
  namesClass: boolean;
  historyKey: string;
  ref: RefObject<HTMLElement | null>;
}) {
  // What the address said on arrival: the cockpit adds its own focused class right afterwards.
  const [arrival, setArrival] = useState<{ namesClass: boolean } | null>(null);
  if (linked && !arrival) setArrival({ namesClass });
  if (!linked && arrival) setArrival(null);
  const wanted = arrival !== null && !arrival.namesClass;

  // Read through a ref: the cockpit rewrites its own URL, which must not restart the scroll.
  const key = useRef(historyKey);
  useEffect(() => {
    key.current = historyKey;
  }, [historyKey]);

  // The person's first touch ends it, whether or not the rows have arrived.
  const [touched, setTouched] = useState(false);
  if (!wanted && touched) setTouched(false);
  useEffect(() => {
    if (!wanted) return;
    const stop = () => {
      markTickModeScrolled(key.current);
      setTouched(true);
    };
    INPUT_EVENTS.forEach(name => window.addEventListener(name, stop, true));
    return () => INPUT_EVENTS.forEach(name => window.removeEventListener(name, stop, true));
  }, [wanted]);

  useEffect(() => {
    const element = ref.current;
    if (!wanted || !ready || touched || !element || isTickModeScrolled(key.current)) return;
    const scroll = () => element.scrollIntoView?.({ block: 'start' });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scroll);
    scroll();
    observer?.observe(element);
    const timer = window.setTimeout(() => {
      markTickModeScrolled(key.current);
      observer?.disconnect();
    }, SETTLE_MS);
    return () => {
      observer?.disconnect();
      window.clearTimeout(timer);
    };
  }, [wanted, ready, touched, ref]);
}
