import { describe, expect, it } from 'vitest';
import { EXHIBITOR_PAGES, pageOpened } from './guideExhibitorPages';

describe('exhibitor pages for the rendered-text walk', () => {
  const cart = EXHIBITOR_PAGES.find(p => p.path === '/cart')!;

  it('accepts the page asked for when it shows its text', () => {
    expect(pageOpened(cart, '/cart', ['Nothing in your entry yet'])).toBe(true);
  });

  it('rejects a redirect, a missing text and an error page', () => {
    expect(pageOpened(cart, '/exhibitor/dashboard', ['Nothing in your entry yet'])).toBe(false);
    expect(pageOpened(cart, '/cart', ['Something else'])).toBe(false);
    expect(pageOpened(cart, '/cart', ['Nothing in your entry yet', 'Ticket not found'])).toBe(
      false
    );
  });

  it('lists each path once', () => {
    const paths = EXHIBITOR_PAGES.map(p => p.path);
    expect(new Set(paths).size).toBe(paths.length);
  });
});
