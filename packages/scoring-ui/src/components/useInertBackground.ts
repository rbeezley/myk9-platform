import { useCallback } from 'react';

/**
 * Makes everything outside a portalled dialog natively `inert` while the given
 * node is mounted (MYK9-3598). The modal's own trap only marks the page
 * `aria-hidden` and hands focus back from its guards on the next animation
 * frame, so when a frame is late Tab walks onto the sheet. `inert` cannot be
 * walked onto. It is lifted on detach, before focus returns to Save.
 */
export function useInertBackground() {
  return useCallback((node: HTMLElement | null) => {
    if (!node) return undefined;
    const body = node.ownerDocument.body;
    let portal: HTMLElement = node;
    while (portal.parentElement && portal.parentElement !== body) portal = portal.parentElement;
    const sealed = Array.from(body.children).filter(
      el => el !== portal && !el.hasAttribute('inert')
    );
    sealed.forEach(el => el.setAttribute('inert', ''));
    return () => sealed.forEach(el => el.removeAttribute('inert'));
  }, []);
}
