import { useEffect, useRef, type RefObject } from 'react';

/** Tabs a direct link (My Club → Members / Payments, a Stripe return) opens to do a task. */
const TASK_TABS = new Set(['members', 'payments']);

/** How long after arrival the page keeps re-aligning while the header above settles. */
const SETTLE_MS = 3000;

const INTERACTION_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

/**
 * MYK9-3004: arriving on the club page by a link to a task tab (/club-admin/members, ?tab=payments)
 * brings the tab strip to the top of the screen, so the selected task and its first action are
 * on screen instead of below the club header. The panel's own heading names the club.
 *
 * Only the tab present at arrival counts: clicking a tab afterwards never scrolls. The officials
 * line and approval notice above the strip load after the first paint and move it, so the strip
 * is re-aligned while the header or the task panel resizes, until the person scrolls, touches or types.
 * `ready` is false until roles settle (a Payments link is rewritten to Shows if not allowed).
 */
export function useLandOnClubTask(
  arrivalTab: string,
  activeTab: string,
  ready: boolean,
  targetRef: RefObject<HTMLElement | null>,
  watchRef: RefObject<HTMLElement | null>
): void {
  const arrival = useRef(arrivalTab);
  const done = useRef(false);

  useEffect(() => {
    if (done.current || !ready) return;
    const target = targetRef.current;
    if (!target || !TASK_TABS.has(arrival.current) || activeTab !== arrival.current) return;

    let interacted = false;
    const stop = () => {
      interacted = true;
    };
    INTERACTION_EVENTS.forEach(name => window.addEventListener(name, stop, { passive: true }));

    const align = () => {
      if (!interacted) target.scrollIntoView({ block: 'start' });
    };
    align();
    // Header growth (officials, approval notice) moves the strip; follow it for a moment.
    const watched = watchRef.current;
    const observer =
      watched && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(align) : null;
    if (watched) observer?.observe(watched);
    // The task panel loads after the tabs paint; its growth is what makes room to scroll.
    observer?.observe(target);
    const cleanup = () => {
      observer?.disconnect();
      INTERACTION_EVENTS.forEach(name => window.removeEventListener(name, stop));
    };
    const timer = window.setTimeout(() => {
      done.current = true;
      cleanup();
    }, SETTLE_MS);

    return () => {
      window.clearTimeout(timer);
      cleanup();
    };
  }, [ready, activeTab, targetRef, watchRef]);
}
