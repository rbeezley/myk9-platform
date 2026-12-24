const GIVE_UP_MS = 30_000;
/** Anything the exhibitor does themselves ends the jump: it must never pull them back. */
const TAKEOVER_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

let cancelPending: (() => void) | undefined;

function bringIntoView(entryId: string): boolean {
  const row = document.querySelector<HTMLElement>(`[data-entry-id="${CSS.escape(entryId)}"]`);
  if (!row) return false;
  row.scrollIntoView({ block: 'center' });
  const target = row.querySelector<HTMLElement>('a, button') ?? row;
  target.focus({ preventScroll: true });
  return true;
}

/**
 * Brings one run's row into view once the tab holding it has drawn it. The list may still be
 * loading on venue Wi-Fi, so it waits for the row, until the exhibitor does something else.
 */
export function focusEntryRow(entryId: string): void {
  cancelPending?.();
  // Deferred so the click that asked for the jump is over before its events count as a takeover.
  const start = window.setTimeout(() => {
    if (bringIntoView(entryId)) return;
    const observer = new MutationObserver(() => {
      if (bringIntoView(entryId)) stop();
    });
    const timeout = window.setTimeout(() => stop(), GIVE_UP_MS);
    const stop = () => {
      observer.disconnect();
      window.clearTimeout(timeout);
      TAKEOVER_EVENTS.forEach(type => window.removeEventListener(type, stop));
      cancelPending = undefined;
    };
    observer.observe(document.body, { childList: true, subtree: true });
    TAKEOVER_EVENTS.forEach(type => window.addEventListener(type, stop, { passive: true }));
    cancelPending = stop;
  });
  cancelPending = () => window.clearTimeout(start);
}
