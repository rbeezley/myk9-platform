import { useEffect, useRef, useState } from 'react';

/**
 * True once more than half of the target has gone up under a sticky bar, so the bar can offer the
 * target's action exactly when the target stops being usable. It compares the two boxes on every
 * scroll, so the app header and the bar's own height are counted, and a jump reads the same as a
 * slow scroll.
 */
export function useScrolledUnder<T extends HTMLElement>(rewatch: unknown) {
  const targetRef = useRef<T>(null);
  const barRef = useRef<HTMLElement>(null);
  const [under, setUnder] = useState(false);

  useEffect(() => {
    const check = () => {
      const target = targetRef.current;
      const bar = barRef.current;
      if (!target || !bar) return;
      const box = target.getBoundingClientRect();
      // Nothing to judge while the target has no box (the page is still hidden or unlaid-out).
      if (box.height === 0) return;
      const barBox = bar.getBoundingClientRect();
      // A bar placed below its target (Banner) is compared where it sticks, not where it sits in
      // the page, or the target would read as covered before anyone had scrolled.
      const stickyTop = parseFloat(getComputedStyle(bar).top);
      // A bar hidden at this width (the phone strips) has an empty box: compare where it would
      // stick, under the app header, instead of at the very top of the window.
      const line = Number.isNaN(stickyTop)
        ? barBox.bottom
        : barBox.height === 0
          ? stickyTop
          : Math.min(barBox.bottom, stickyTop + barBox.height);
      setUnder(box.top + box.height / 2 < line);
    };
    check();
    // Capture, so a scroll inside an app container is heard as well as the window's.
    window.addEventListener('scroll', check, { capture: true, passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check, { capture: true });
      window.removeEventListener('resize', check);
    };
  }, [rewatch]);

  return { targetRef, barRef, under };
}
