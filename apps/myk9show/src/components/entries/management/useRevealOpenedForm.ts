import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * INTENT: a form opened from the queue shows its next step without the secretary scrolling for
 * it (MYK9-3276). When the checklist would end below the screen (a short laptop, a phone), or
 * the form's top would sit above it (a phone, opened from far down the list), the page moves the
 * form up to its pinned spot. A form that already fits does not move the page.
 */
export function revealForm(pane: HTMLElement): void {
  const form = pane.firstElementChild;
  if (!(form instanceof HTMLElement) || typeof form.scrollIntoView !== 'function') return;
  const checklist = form.querySelector('[data-form-checklist]') ?? form;
  const { top } = form.getBoundingClientRect();
  const pinnedTop = parseFloat(getComputedStyle(form).scrollMarginTop) || 0;
  const cutOffBelow = checklist.getBoundingClientRect().bottom > window.innerHeight;
  // At the pinned spot the form is already as high as it goes, however long it is.
  if (top >= 0 && (!cutOffBelow || top <= pinnedTop)) return;
  form.scrollIntoView({ block: 'start', behavior: 'instant' });
}

/** `paneRef` goes on the form's wrapper; call `requestReveal` when a row opens its form. */
export function useRevealOpenedForm(focusedKey: string | null) {
  const paneRef = useRef<HTMLDivElement>(null);
  const [request, setRequest] = useState(0);
  const handled = useRef(0);

  // Every render until the pane is there: the URL and the narrow layout can arrive separately.
  // Runs after the form's own focus-on-mount (a child effect), so it has the last word on scroll.
  useEffect(() => {
    const pane = paneRef.current;
    if (request === handled.current || !pane || !focusedKey) return;
    handled.current = request;
    revealForm(pane);
  });

  const requestReveal = useCallback(() => setRequest(n => n + 1), []);
  return { paneRef, requestReveal };
}
