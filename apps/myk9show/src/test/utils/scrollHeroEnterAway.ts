import { vi } from 'vitest';

/**
 * jsdom has no layout, so this gives the page a shape in which the hero's Enter button
 * (`selector`) is above the top of the window and everything else is below it. Call it before
 * rendering, and `vi.restoreAllMocks()` afterwards.
 */
export function scrollHeroEnterAway(selector: string): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const top = this.matches(selector) ? -200 : 48;
    return { top, bottom: top + 48, height: 48 } as DOMRect;
  });
}
