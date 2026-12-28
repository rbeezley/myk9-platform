import { useEffect, type RefObject } from 'react';

/** Rows and the class panel arrive after the first scroll; past this the page is left alone. */
export const SETTLE_MS = 4000;

const INPUT_EVENTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'] as const;

// MYK9-3698: one request and one judge list, whichever arrives first. Only the button that asks
// for the list makes a request, so a refresh, a return link or a plain grouping scrolls nothing.
let judgeList: HTMLElement | null = null;
let requested = false;
let observer: ResizeObserver | null = null;
let timer = 0;

// The observer holds the schedule it watched, so it is let go of, not only disconnected.
function stopWatching() {
  observer?.disconnect();
  observer = null;
}

export function dropJudgeListScroll() {
  requested = false;
  stopWatching();
  window.clearTimeout(timer);
  INPUT_EVENTS.forEach(name => window.removeEventListener(name, dropJudgeListScroll, true));
}

// Followed while it grows: a short page cannot scroll far enough yet.
function follow() {
  const element = judgeList;
  if (!requested || !element) return;
  const scroll = () => element.scrollIntoView?.({ block: 'start' });
  stopWatching();
  observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scroll);
  scroll();
  observer?.observe(element);
  window.clearTimeout(timer);
  timer = window.setTimeout(dropJudgeListScroll, SETTLE_MS);
}

/** "Assign judges to classes": bring the judge list into view, until the person touches the page. */
export function requestJudgeListScroll() {
  dropJudgeListScroll();
  requested = true;
  INPUT_EVENTS.forEach(name => window.addEventListener(name, dropJudgeListScroll, true));
  follow();
}

/** The schedule offers itself once the judge view's tick mode has its rows on screen. */
export function useScrollToClassSelection({
  ready,
  ref,
}: {
  ready: boolean;
  ref: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    const element = ref.current;
    if (!ready || !element) return;
    judgeList = element;
    follow();
    return () => {
      judgeList = null;
      stopWatching();
    };
  }, [ready, ref]);
}
