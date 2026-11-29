import { useEffect, useRef, useState } from 'react';

/**
 * True once the element behind `ref` is within `rootMargin` of the viewport, and then stays
 * true. Used to load the parts of the landing page that need the database client only when a
 * visitor is about to see them (MYK9-2584). Where the browser has no IntersectionObserver the
 * answer is true at once, so nothing is held back.
 */
export function useNearViewport<T extends Element>(rootMargin = '600px 0px') {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const node = ref.current;
    if (near || !node) return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setNear(true);
      },
      { rootMargin }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [near, rootMargin]);

  return { ref, near };
}
