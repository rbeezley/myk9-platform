import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Whether the element's top and bottom edges are what a tap there would hit. The browser's own
 * hit test covers every way it can be out of sight: off screen, clipped by a scrolling pane, or
 * under the app header, the pinned show header or the tab strip.
 */
function inSight(element: Element): boolean {
  const { left, width, top, bottom } = element.getBoundingClientRect();
  return [top + 1, bottom - 1].every(y =>
    element.contains(document.elementFromPoint?.(left + width / 2, y) ?? null)
  );
}

/**
 * INTENT: a form opened from the queue shows its next step without the secretary scrolling for
 * it (MYK9-3276). When the form's name or the checklist's last button is out of sight (a short
 * laptop, a phone, a list scrolled far down), the form is brought to the top; its scroll margin
 * says where that is. A form already in sight does not move the page.
 */
export function revealForm(wrapper: HTMLElement): void {
  const form = wrapper.firstElementChild;
  if (!(form instanceof HTMLElement) || typeof form.scrollIntoView !== 'function') return;
  const heading = form.querySelector('h2') ?? form;
  const buttons = form.querySelectorAll('[data-form-checklist] button');
  const lastAction = buttons[buttons.length - 1] ?? heading;
  if (inSight(heading) && inSight(lastAction)) return;
  form.scrollIntoView({ block: 'start', behavior: 'instant' });
}

/** `paneRef` goes on the form's wrapper; call `requestReveal` with the form a row opens. */
export function useRevealOpenedForm(focusedKey: string | null) {
  const paneRef = useRef<HTMLDivElement>(null);
  const [request, setRequest] = useState<{ key: string } | null>(null);
  const handled = useRef<{ key: string } | null>(null);

  // Every render until the asked-for form is in the pane: the URL (a router transition) and the
  // narrow layout arrive after the click, and the pane still holds the previous form until then.
  // Runs after the form's own focus-on-mount (a child effect), so it has the last word on scroll.
  useEffect(() => {
    const wrapper = paneRef.current;
    if (!request || request === handled.current || !wrapper || request.key !== focusedKey) return;
    handled.current = request;
    revealForm(wrapper);
  });

  const requestReveal = useCallback((key: string) => setRequest({ key }), []);
  return { paneRef, requestReveal };
}
