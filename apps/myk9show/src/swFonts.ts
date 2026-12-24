/**
 * Offline storage for the app's fonts that are not in the first download (all but the body font).
 * Kept out of sw-custom.ts so it can be tested without a service worker.
 */

export const APP_FONT_CACHE = 'app-fonts';

/** A font file this site serves. Precached ones are answered by the precache route first. */
export function isAppFontRequest(url: URL, sameOrigin: boolean): boolean {
  return sameOrigin && /^\/assets\/woff2\/[^/]+\.woff2$/.test(url.pathname);
}

/**
 * Store only a real font. On Vercel a file that no longer exists answers with index.html and status
 * 200 (MYK9-1188); `CacheFirst` would keep that page as the font for good.
 */
export function cacheableFontResponse(response: Response | null): Response | null {
  if (!response || response.status !== 200) return null;
  return /^font\//i.test(response.headers.get('content-type') ?? '') ? response : null;
}
