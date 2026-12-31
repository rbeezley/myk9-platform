import { screen } from '@testing-library/react';
import { expect, vi } from 'vitest';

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

/**
 * The page's entry actions, checked both ways: exactly `count` links go to `href`, they are the
 * same links that carry the Enter name, and they all read alike. So neither a second link under
 * another name nor a named link to somewhere else gets through.
 */
export function expectEnterLinks({
  name,
  href,
  count,
  ignoreCase = false,
}: {
  name: RegExp;
  href: string;
  count: number;
  /** Banner and Headline capitalise the hero and strip buttons differently. */
  ignoreCase?: boolean;
}): void {
  const links = Array.from(document.querySelectorAll(`a[href="${href}"]`));
  expect(links).toHaveLength(count);
  expect(screen.getAllByRole('link', { name })).toEqual(links);
  const copy = links.map(link => link.textContent?.trim() ?? '');
  expect(new Set(ignoreCase ? copy.map(text => text.toLowerCase()) : copy).size).toBe(1);
}
