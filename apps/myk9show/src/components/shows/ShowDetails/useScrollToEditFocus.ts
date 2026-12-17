import { useEffect } from 'react';
import {
  SHOW_EDIT_FOCUS_TARGETS,
  type ShowEditFocus,
  type ShowEditTab,
} from '@/components/shows/showEditRoutes';

/** The tab each focus target lives on; the scroll waits until the panel shows that tab. */
const FOCUS_TAB: Record<ShowEditFocus, ShowEditTab> = {
  'entry-dates': 'basic',
  'own-premium': 'venue',
  'day-of-entries': 'venue',
  'club-waivers': 'venue',
};

/** About half a second of frames: the panel and its tab mount just after the link lands. */
const FIND_FRAMES = 30;
/**
 * About ten seconds for a target inside a section that downloads on first use (the Club waivers
 * card, `onDemandOnline`): the code can take that long on a slow connection. Offline it never
 * mounts, so the search ends here and the panel simply stays where it opened.
 */
const ON_DEMAND_FIND_FRAMES = 600;
const ON_DEMAND_TARGETS: readonly ShowEditFocus[] = ['club-waivers'];
/** About a second and a half of frames to keep the target in view while the layout settles. */
const SETTLE_FRAMES = 90;
/** Space kept between the target and the edge of the scroller. */
const EDGE_MARGIN_PX = 16;
/** Anything the secretary does themselves ends the scroll: it must never fight their hand. */
const USER_INPUT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** A button, or a card heading made focusable with tabIndex -1 (Day-of entries, Club waivers). */
const isFocusTarget = (target: HTMLElement) =>
  target.tagName === 'BUTTON' || target.getAttribute('tabindex') === '-1';

/** The nearest ancestor that actually scrolls vertically, or null when the page itself does. */
function scrollerOf(target: HTMLElement): HTMLElement | null {
  for (let node = target.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
  }
  return null;
}

/**
 * Centre `target` in its scroller unless it is already clear of both edges. The panel's footer is a
 * sibling of the scroller, so the scroller's own rect is the visible area: nothing sits under it.
 * Returns false when the target has no scroller of its own, so the caller can use the page scroll.
 */
function revealInScroller(target: HTMLElement): boolean {
  const scroller = scrollerOf(target);
  if (!scroller) return false;
  const area = scroller.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  if (box.top >= area.top + EDGE_MARGIN_PX && box.bottom <= area.bottom - EDGE_MARGIN_PX) {
    return true;
  }
  scroller.scrollTop += box.top + box.height / 2 - (area.top + area.height / 2);
  return true;
}

/**
 * MYK9-2836 / MYK9-2837: once the Edit panel is open on the target's tab, bring that control into
 * view and keep it there while the layout settles. The panel mounts its content a frame or two
 * after it opens, and rows above the target (the show's trials) finish loading after that, so a
 * single scroll lands short. Each frame the target is checked and re-centred only when it has
 * drifted out of view; the secretary's own scroll, touch or key press ends it. `onDone` clears
 * the one-shot request when it ends, however it ends.
 */
export function useScrollToEditFocus(
  focus: ShowEditFocus | null,
  activeTab: ShowEditTab,
  onDone: () => void
): void {
  useEffect(() => {
    if (!focus || FOCUS_TAB[focus] !== activeTab) return;
    let frames = 0;
    const findFrames = ON_DEMAND_TARGETS.includes(focus) ? ON_DEMAND_FIND_FRAMES : FIND_FRAMES;
    let settled = 0;
    let handle = 0;
    let finished = false;
    let focused = false;
    const listenerOptions = { passive: true, capture: true } as const;
    const removeListeners = () => {
      for (const type of USER_INPUT_EVENTS)
        window.removeEventListener(type, finish, listenerOptions);
    };

    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(handle);
      removeListeners();
      onDone();
    };
    for (const type of USER_INPUT_EVENTS) {
      window.addEventListener(type, finish, listenerOptions);
    }

    const step = () => {
      const target = document.getElementById(SHOW_EDIT_FOCUS_TARGETS[focus]);
      if (!target) {
        frames += 1;
        if (frames >= findFrames) return finish();
      } else if (!revealInScroller(target)) {
        // No scroller of its own: the page scrolls, once.
        target.scrollIntoView({ block: 'center' });
        if (isFocusTarget(target)) target.focus({ preventScroll: true });
        return finish();
      } else {
        // A button (the Entry Period picker) takes keyboard focus once, without scrolling: the
        // loop below owns the scroll position.
        if (!focused && isFocusTarget(target)) target.focus({ preventScroll: true });
        focused = true;
        settled += 1;
        if (settled >= SETTLE_FRAMES) return finish();
      }
      handle = requestAnimationFrame(step);
    };
    handle = requestAnimationFrame(step);

    return () => {
      finished = true;
      cancelAnimationFrame(handle);
      removeListeners();
    };
    // onDone is a state clear; re-running on its identity would restart the search every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, activeTab]);
}
