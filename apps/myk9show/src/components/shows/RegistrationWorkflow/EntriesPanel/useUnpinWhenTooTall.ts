import { useCallback, useEffect, useRef, useState } from 'react';

/** Past this share of the screen, a pinned footer leaves no room to read the step behind it. */
const MAX_PINNED_SHARE = 0.5;

/**
 * MYK9-3885: at large text sizes the phone bar's rows wrap until they cover the step, and the
 * entry agreement under it cannot be reached. Attach the returned ref to the bar's always-shown
 * rows (not the drawer, which is meant to be tall): while they take more than half the screen,
 * the bar should sit at the end of the step instead of sticking to the bottom.
 */
export function useUnpinWhenTooTall(): [(node: HTMLElement | null) => void, boolean] {
  const [tooTall, setTooTall] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);

  const ref = useCallback((node: HTMLElement | null) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    if (!node) return;

    const measure = () =>
      setTooTall(node.getBoundingClientRect().height > window.innerHeight * MAX_PINNED_SHARE);
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(node);
    cleanupRef.current = () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => () => cleanupRef.current?.(), []);

  return [ref, tooTall];
}
