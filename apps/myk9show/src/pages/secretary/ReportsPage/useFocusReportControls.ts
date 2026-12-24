import { useCallback, useEffect, useRef, type RefObject } from 'react';

/**
 * The catalog sits above the filters, Print button and preview, so below `lg` (where every
 * card stacks) picking a report would leave the secretary looking at the catalog with the
 * controls pages away. One Print button stays where it is; instead, selecting a report
 * (and arriving on a deep link that names one) moves focus to the controls region and
 * scrolls it into view, instantly when the user prefers reduced motion. When the controls are
 * hidden (the Financial Report's Trial entries and fees view), focus goes to `fallbackRef`, the
 * visible selected-report region, since a browser cannot focus or scroll to a hidden element.
 */
export function useFocusReportControls(opts: {
  focusOnMount: boolean;
  fallbackRef?: RefObject<HTMLElement | null>;
}) {
  const controlsRef = useRef<HTMLDivElement>(null);
  const { fallbackRef } = opts;

  const focusControls = useCallback(
    (options?: { scroll?: boolean }) => {
      const controls = controlsRef.current;
      const el = controls?.closest('.hidden') ? fallbackRef?.current : controls;
      if (!el) return;
      el.focus({ preventScroll: true });
      if (options?.scroll === false) return;
      const reduce =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // The whole pane is left where it is when it already fits: scrolling it to the top would put
      // its title under the sticky show header (MYK9-3424).
      const block = el === controls ? 'start' : 'nearest';
      el.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block });
    },
    [fallbackRef]
  );

  const { focusOnMount } = opts;
  useEffect(() => {
    if (focusOnMount) focusControls();
    // Mount only: a deep link names its report once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { controlsRef, focusControls };
}
