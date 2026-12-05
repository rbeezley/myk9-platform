/**
 * The Undo toast's own clock (MYK9-2773).
 *
 * Sonner pauses a toast while the pointer is over the stack, but its hold is a piece of React
 * state that it resets whenever the toast list changes with one toast left. Any
 * `toast.dismiss(id)`, even of a toast that is not showing, changes that list, and the sync
 * dismisses its failure notice after every good download. So with the pointer resting on Undo,
 * the next sync restarted the timer and Undo closed under the pointer. This clock asks the page,
 * not sonner, whether she is still on the toast, so nothing else on the page can end the hold.
 */

/** How often the clock looks at the toast. Small next to the 8 second window. */
export const UNDO_CLOCK_TICK_MS = 250;

/** Sonner's attribute on the stack (`<ol>`) that holds every toast. */
const TOASTER_SELECTOR = '[data-sonner-toaster]';

const activeClocks = new Set<() => void>();

/**
 * Test-only: stops every clock still running. A clock is a real interval, so one started under a
 * mocked `sonner` (no toast ever reaches the page to end it) outlives its test and, 8 seconds
 * later, calls `onExpire` in whichever file the worker is running (MYK9-2807).
 */
export function stopAllUndoToastClocksForTests(): number {
  const n = activeClocks.size;
  [...activeClocks].forEach(stop => stop());
  return n;
}

/**
 * Counts `windowMs` of time while she is not on the toast, then calls `onExpire` once. The clock
 * holds while the pointer is over the toast stack, while focus is inside it (keyboard users
 * tabbing to Undo), and while the tab is hidden. It stops for good once the toast, having been
 * on the page, leaves it. Returns a function that stops it.
 */
export function startUndoToastClock({
  toastClass,
  windowMs,
  onExpire,
}: {
  /** A class only this toast carries, so its element can be found. Letters, digits and `-`. */
  toastClass: string;
  windowMs: number;
  onExpire: () => void;
}): () => void {
  let remaining = windowMs;
  let last = performance.now();
  let stack: HTMLElement | null = null;
  let pointerOn = false;
  let stopped = false;

  const enter = () => {
    pointerOn = true;
  };
  const leave = () => {
    pointerOn = false;
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    activeClocks.delete(stop);
    clearInterval(timer);
    stack?.removeEventListener('mouseenter', enter);
    stack?.removeEventListener('mousemove', enter);
    stack?.removeEventListener('mouseleave', leave);
  };

  const held = (element: HTMLElement | null): boolean => {
    if (typeof document !== 'undefined' && document.hidden) return true;
    if (!element || !stack) return false;
    // `:hover` is the browser's own answer and needs no event; the listeners cover a test DOM
    // and a pointer that arrived before the listeners did and has since moved.
    return pointerOn || stack.matches(':hover') || stack.contains(document.activeElement);
  };

  const tick = () => {
    // A tick already queued when the clock stopped must not act on it.
    if (stopped) return;
    const now = performance.now();
    // A gap much longer than a tick means the browser suspended the page (a backgrounded app, a
    // locked device). She was away from the screen, not looking at Undo, so that gap is not hers
    // to lose: count at most two ticks of it and give her the rest of the window on return.
    const elapsed = Math.min(now - last, UNDO_CLOCK_TICK_MS * 2);
    last = now;
    const element =
      typeof document === 'undefined'
        ? null
        : document.querySelector<HTMLElement>(`.${toastClass}`);
    if (element && !stack) {
      stack = element.closest<HTMLElement>(TOASTER_SELECTOR) ?? element;
      stack.addEventListener('mouseenter', enter);
      stack.addEventListener('mousemove', enter);
      stack.addEventListener('mouseleave', leave);
    }
    if (stack && !element) {
      // It was on the page and is gone: closed, swept by a page change, or undone.
      stop();
      return;
    }
    if (held(element)) return;
    remaining -= elapsed;
    if (remaining <= 0) {
      stop();
      onExpire();
    }
  };

  const timer = setInterval(tick, UNDO_CLOCK_TICK_MS);
  activeClocks.add(stop);
  return stop;
}
