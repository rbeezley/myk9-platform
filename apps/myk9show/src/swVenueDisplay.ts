import { VENUE_DISPLAY_ROUTE_PATHS } from './utils/venueDisplayRoutePaths';

/**
 * Keeps server-sent push notifications off a venue display, such as the TV
 * run-order board on a wall monitor (MYK9-3306). The page already keeps its own
 * toasts, sounds and voice off the board (MYK9-3303); this is the service
 * worker's half, for the system notification a push would pop up over it.
 *
 * Nothing is lost by holding a push: every push mirrors a database row (a
 * message, an announcement, a wait list offer, a class status) that the app
 * delivers to the owner's own inbox through its normal in-app path. The push
 * is only the system popup.
 *
 * Runs inside the service worker, so it must not import React Router: that
 * would pull React into the worker. The board's route patterns come from the
 * import-free `venueDisplayRoutePaths.ts`, compiled here the way React Router
 * compiles them; `swVenueDisplay.test.ts` holds this matcher to the app's
 * router-based `isVenueDisplayPath` on the same URLs.
 *
 * INTENT: a venue screen shows the show, never the person who opened it.
 */

function compileRoutePattern(path: string): RegExp {
  if (/[?*]/.test(path)) {
    throw new Error(
      `Venue display route "${path}" uses optional or splat segments, which the service worker matcher does not support.`
    );
  }
  const source = path
    .replace(/^\/*/, '/')
    .replace(/[\\.*+^${}|()[\]]/g, '\\$&')
    .replace(/\/:[\w-]+/g, '/([^\\/]+)');
  // React Router matches routes case-insensitively and allows trailing slashes.
  return new RegExp(`^${source}\\/*$`, 'i');
}

const VENUE_DISPLAY_PATTERNS = VENUE_DISPLAY_ROUTE_PATHS.map(compileRoutePattern);

/** React Router's decoding: each segment decoded, an encoded slash kept encoded. */
function decodePathLikeRouter(pathname: string): string {
  try {
    return pathname
      .split('/')
      .map(segment => decodeURIComponent(segment).replace(/\//g, '%2F'))
      .join('/');
  } catch {
    return pathname;
  }
}

export function isVenueDisplayUrlPath(pathname: string): boolean {
  const decoded = decodePathLikeRouter(pathname);
  return VENUE_DISPLAY_PATTERNS.some(pattern => pattern.test(decoded));
}

/** The parts of a service worker `WindowClient` this module reads. */
export interface PushWindowClient {
  readonly url: string;
  readonly visibilityState: DocumentVisibilityState;
}

function isOnVenueDisplay(client: PushWindowClient): boolean {
  try {
    return isVenueDisplayUrlPath(new URL(client.url).pathname);
  } catch {
    return false;
  }
}

export function hasVisibleVenueDisplay(clients: readonly PushWindowClient[]): boolean {
  return clients.some(client => client.visibilityState === 'visible' && isOnVenueDisplay(client));
}

/**
 * Whether this browser lets a push show nothing while one of the site's pages
 * is visible. Chromium does: it skips its "site updated in the background"
 * notice when a tab of the origin is visible. Safari (every iOS browser) has
 * no such exemption and revokes the push subscription after a few pushes that
 * show nothing; Firefox counts them against a per-site quota. Those browsers
 * get a neutral notice instead, with no private text.
 */
export function browserAllowsQuietPush(userAgent: string): boolean {
  if (/\b(CriOS|EdgiOS|FxiOS|OPiOS)\//.test(userAgent)) return false;
  return /\b(Chrome|Chromium)\//.test(userAgent);
}

/** Tag of the neutral notice. Clicking it only closes it: the board stays put. */
export const VENUE_DISPLAY_HELD_TAG = 'myk9-venue-display-held';

export const VENUE_DISPLAY_HELD_TITLE = 'myK9Show';

export function venueDisplayHeldNoticeOptions(): NotificationOptions {
  return {
    body: 'You have a new notice. Open myK9Show on your own device to read it.',
    icon: '/pwa-192x192.png',
    badge: '/notification-badge-96.png',
    tag: VENUE_DISPLAY_HELD_TAG,
    silent: true,
    data: {},
  };
}

export type PushPresentation = 'show' | 'hold' | 'neutral';

export function choosePushPresentation(
  clients: readonly PushWindowClient[],
  userAgent: string
): PushPresentation {
  if (!hasVisibleVenueDisplay(clients)) return 'show';
  return browserAllowsQuietPush(userAgent) ? 'hold' : 'neutral';
}

export interface PushPresenter {
  matchWindowClients: () => Promise<readonly PushWindowClient[]>;
  showNotification: (title: string, options: NotificationOptions) => Promise<void>;
  userAgent: string;
}

/**
 * Shows a push, unless a visible window is on a venue display. If the windows
 * cannot be read, shows it as before: the check never costs a normal push.
 */
export async function presentPush(
  title: string,
  options: NotificationOptions,
  presenter: PushPresenter
): Promise<void> {
  let presentation: PushPresentation = 'show';
  try {
    presentation = choosePushPresentation(
      await presenter.matchWindowClients(),
      presenter.userAgent
    );
  } catch {
    presentation = 'show';
  }

  if (presentation === 'hold') return;
  if (presentation === 'neutral') {
    await presenter.showNotification(VENUE_DISPLAY_HELD_TITLE, venueDisplayHeldNoticeOptions());
    return;
  }
  await presenter.showNotification(title, options);
}
