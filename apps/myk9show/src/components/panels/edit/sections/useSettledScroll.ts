import { useEffect } from 'react';

/** One control or section to bring into view, identified by its DOM id. */
export interface ScrollRequest {
  targetId: string;
  /** `center` for a control; `start` puts a section's top at the top of the panel. */
  block: 'center' | 'start';
}

/** About half a second of frames: the panel and its content mount just after a link lands. */
const FIND_FRAMES = 30;
/** About a second and a half of frames to keep the target in view while the layout settles. */
const SETTLE_FRAMES = 90;
/** Space kept between the target and the edge of the scroller. */
const EDGE_MARGIN_PX = 16;
/** Anything the secretary does themselves ends the scroll: it must never fight their hand. */
export const USER_INPUT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** A button, a text field, or an element made focusable with tabIndex -1. */
const isFocusTarget = (target: HTMLElement) =>
  ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) ||
  target.getAttribute('tabindex') === '-1';

/** The nearest ancestor set to scroll vertically, or null when the page itself does. */
export function scrollerOf(target: HTMLElement): HTMLElement | null {
  for (let node = target.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/**
 * Bring `target` into view inside its scroller. A control is centred unless already clear of both
 * edges; a section is aligned to the top. The panel's footer is a sibling of the scroller, so the
 * scroller's own rect is the visible area: nothing sits under it.
 */
function revealInScroller(
  target: HTMLElement,
  scroller: HTMLElement,
  block: ScrollRequest['block']
) {
  const area = scroller.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  if (block === 'start') {
    // The target's own `scroll-margin-top` covers whatever stays pinned above it.
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || EDGE_MARGIN_PX;
    const drift = box.top - area.top - margin;
    if (Math.abs(drift) > 1) scroller.scrollTop += drift;
    return;
  }
  // A sectioned panel pins its phone picker over the top; the section's scroll margin clears it.
  const section = target.closest('section');
  const clearTop = (section && parseFloat(getComputedStyle(section).scrollMarginTop)) || 0;
  const top = area.top + Math.max(clearTop, EDGE_MARGIN_PX);
  if (box.top >= top && box.bottom <= area.bottom - EDGE_MARGIN_PX) return;
  scroller.scrollTop += box.top + box.height / 2 - (area.top + area.height / 2);
}

/**
 * MYK9-2836 / MYK9-2837: bring the requested element into view and keep it there while the layout
 * settles. A panel mounts its content a frame or two after it opens, and rows above the target
 * (the show's trials) finish loading after that, so a single scroll lands short. Each frame the
 * target is checked and re-placed only when it has drifted; the secretary's own scroll, touch or
 * key press ends it. `onDone` clears the one-shot request when it ends, however it ends.
 */
export function useSettledScroll(request: ScrollRequest | null, onDone: () => void): void {
  useEffect(() => {
    if (!request) return;
    let frames = 0;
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
      const target = document.getElementById(request.targetId);
      if (!target) {
        frames += 1;
        if (frames >= FIND_FRAMES) return finish();
      } else {
        const scroller = scrollerOf(target);
        if (!scroller) {
          // No scroller of its own: the page scrolls, once.
          target.scrollIntoView?.({ block: request.block });
          if (isFocusTarget(target)) target.focus({ preventScroll: true });
          return finish();
        }
        revealInScroller(target, scroller, request.block);
        // It takes keyboard focus once, without scrolling: this loop owns the scroll position.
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
  }, [request]);
}
