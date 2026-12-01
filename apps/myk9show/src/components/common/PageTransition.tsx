/**
 * Page transition wrapper.
 *
 * Wraps page content with a subtle fade + slide-up entrance animation, done in
 * CSS (tailwindcss-animate) so the signed-in shell carries no animation library.
 * Respects `prefers-reduced-motion`: when enabled the content renders
 * instantly, without a wrapper and without animation.
 *
 * // INTENT: Animations are purposeful state-change indicators, never
 * // decorative. Keep durations short (200-300ms) so the UI feels
 * // responsive rather than sluggish. See docs/INTENT.md §3 "Calm Over Clever".
 */

import { type ReactNode, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';

interface PageTransitionProps {
  children: ReactNode;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener?.('change', onChange);
  return () => query.removeEventListener?.('change', onChange);
}

function getReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** Default page entrance: fade + subtle slide-up, replayed on each path change. */
export function PageTransition({ children }: PageTransitionProps) {
  const location = useLocation();
  const reduced = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false);

  if (reduced) {
    return <>{children}</>;
  }

  return (
    <div
      key={location.pathname}
      className="w-full animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out"
    >
      {children}
    </div>
  );
}
