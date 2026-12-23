import { useEffect, useState } from 'react';
import { useReducedMotion } from './useReducedMotion';

/**
 * Single-use IntersectionObserver hook. Attach the returned `ref` to an
 * element; when ≥ `threshold` of it enters the viewport once, `revealed`
 * flips to `true` and stays. Used by ornament rules, section headings,
 * capacity bars, journey timelines across all premium styles.
 *
 * `ref` is a callback ref, not an object ref: several sections render nothing
 * until their data arrives (judges, officers), so the element can mount after
 * the first effect run. Holding the node in state re-attaches the observer then
 * (MYK9-3380).
 *
 * Behavior under reduced-motion: returns `revealed = true` immediately and
 * never observes — components render their settled end-state on mount.
 *
 * Behavior in non-browser (SSR / vitest) environments without
 * `IntersectionObserver`: also returns `revealed = true` immediately. Better
 * to render the visible state in tests than to leave reveal-targets blank.
 */
export function useRevealOnScroll<T extends HTMLElement = HTMLElement>(
  threshold = 0.18
): { ref: React.RefCallback<T>; revealed: boolean } {
  const [node, ref] = useState<T | null>(null);
  const reduced = useReducedMotion();
  const [revealed, setRevealed] = useState(
    () => reduced || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined'
  );

  useEffect(() => {
    if (reduced || typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return;
    }
    if (!node || revealed) return;

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [node, reduced, revealed, threshold]);

  return { ref, revealed };
}
