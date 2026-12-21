import { useEffect } from 'react';
import { isVenueDisplayPath } from '@/utils/venueDisplayRoutes';

/**
 * Makes every move onto or off a venue display (the TV board) a full page load
 * (MYK9-3306).
 *
 * The service worker keeps push notifications off a visible board by reading
 * each window's URL, and a window's URL there is the address its document was
 * LOADED at: it does not follow in-app navigation (Safari and Firefox, and
 * Chromium since it matched the spec). A board reached by an in-app link, the
 * only way in from an installed app with no address bar, would otherwise look
 * to the worker like the page it started on, and a private push would pop up
 * over it. Reloading at the board's address makes the two agree, and leaving
 * the board the same way lets pushes show normally again.
 */

const RELOAD_GUARD_KEY = 'myk9:venue-display-reload';

/** The path the current document was loaded at, or null where the browser does not say. */
export function readDocumentLoadPath(): string | null {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return null;
  }
  const [entry] = performance.getEntriesByType('navigation');
  if (!entry?.name) return null;
  try {
    return new URL(entry.name).pathname;
  } catch {
    return null;
  }
}

export function needsVenueDisplayReload(currentPath: string, loadPath: string | null): boolean {
  if (loadPath === null) return false;
  return isVenueDisplayPath(currentPath) !== isVenueDisplayPath(loadPath);
}

function readGuard(): string | null {
  try {
    return window.sessionStorage.getItem(RELOAD_GUARD_KEY);
  } catch {
    return null;
  }
}

function writeGuard(href: string | null): void {
  try {
    if (href === null) window.sessionStorage.removeItem(RELOAD_GUARD_KEY);
    else window.sessionStorage.setItem(RELOAD_GUARD_KEY, href);
  } catch {
    /* without storage the reload still happens; the guard only stops a loop */
  }
}

export function useVenueDisplayDocumentBoundary(pathname: string): void {
  useEffect(() => {
    if (!needsVenueDisplayReload(pathname, readDocumentLoadPath())) {
      // The document and the route agree, so any earlier reload landed.
      writeGuard(null);
      return;
    }
    // Offline, the board's address is not one the service worker can load, so
    // a reload would land on the browser's error page; keep the running app.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const { href } = window.location;
    // One reload per address: if the browser still reports the old load
    // address afterwards, stay put rather than reload forever.
    if (readGuard() === href) return;
    writeGuard(href);
    window.location.replace(href);
  }, [pathname]);
}
