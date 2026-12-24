import { describe, expect, it } from 'vitest';
import { cacheableFontResponse, isAppFontRequest } from './swFonts';

const at = (path: string) => new URL(path, 'https://myk9show.com');

describe('app font storage', () => {
  it('takes only font files this site serves', () => {
    const font = at('/assets/woff2/montserrat-latin-ext-wght-normal-AbCd1234.woff2');
    expect(isAppFontRequest(font, true)).toBe(true);
    expect(isAppFontRequest(font, false)).toBe(false);
    expect(isAppFontRequest(at('/assets/woff/inter-latin-400-normal-AbCd1234.woff'), true)).toBe(
      false
    );
    expect(isAppFontRequest(at('/assets/scripts/index-AbCd1234.js'), true)).toBe(false);
  });

  it('stores a font and never the page sent in place of a missing one', () => {
    const font = new Response('x', { headers: { 'content-type': 'font/woff2' } });
    const page = new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
    const error = new Response('', { status: 503, headers: { 'content-type': 'font/woff2' } });
    expect(cacheableFontResponse(font)).toBe(font);
    expect(cacheableFontResponse(page)).toBeNull();
    expect(cacheableFontResponse(error)).toBeNull();
    expect(cacheableFontResponse(null)).toBeNull();
  });
});
